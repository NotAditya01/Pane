import { Networks, xdr } from '@stellar/stellar-sdk';
import { verifyAttestation } from './attestation.js';
import {
  formatAmount,
  formatBool,
  formatDuration,
  formatEnum,
  formatPercent,
  formatTimestamp,
  sanitizeTokenSymbol,
} from './format.js';
import { getReflectorUsdEstimate } from './reflector.js';
import {
  DEFAULT_DISTANT_EXPIRY_LEDGERS,
  authMismatchFreighter2196Flag,
  checkDistantExpiryFlag,
  checkInfiniteAllowanceFlag,
  dedupeRiskFlags,
  descriptorHashMismatchFlag,
  legacyAuthCredentialsFlag,
  nonAsciiTokenSymbolFlag,
  revokedDescriptorFlag,
  tokenMetadataConflictFlag,
} from './risks.js';
import {
  SAC_BUILTIN_FUNCTIONS,
  SAC_POSITIONAL_SPECS,
  resolveTokenMetadata,
  resolveVerifiedSacAsset,
} from './sac.js';
import type {
  AttestationVerificationResult,
  DecodedAuthEntry,
  DecodedAuthInvocation,
  DecodedRawArg,
  DescribeOptions,
  DescribeResult,
  DescribedAuthEntry,
  DescribedAuthNode,
  DescribedField,
  DescribedInvocation,
  FunctionDescriptor,
  RiskFlag,
  Sep48FunctionSpec,
  Sep48Spec,
  Sep48StructSpec,
  TokenMetadata,
} from './types.js';
import { parseSep48Entries, validateDescriptor } from './validator.js';
import {
  checkScValMatchesType,
  decodeXdr,
  extractValueAtPath,
  formatScValRaw,
  scAddressToAuthorizerBase,
  scAddressToStrKey,
  scValToBigIntSafe,
} from './xdr.js';

const EXPIRY_FIELD_NAMES = new Set(['live_until_ledger', 'expiration_ledger']);

interface ResolvedDescriptorContext {
  wasmHash: string;
  rawJson: string;
  fnDescriptor: FunctionDescriptor;
  fnSpec: Sep48FunctionSpec;
  structs: Record<string, Sep48StructSpec>;
  trust?: AttestationVerificationResult;
}

function normalizeSep48Spec(spec: Sep48Spec | xdr.ScSpecEntry[] | undefined): Sep48Spec | undefined {
  if (!spec) return undefined;
  return Array.isArray(spec) ? parseSep48Entries(spec) : spec;
}

function findRawDescriptorForWasm(
  wasmHash: string,
  descriptors: DescribeOptions['descriptors'],
): string | null {
  if (!descriptors) return null;
  const target = wasmHash.toLowerCase();

  if (!Array.isArray(descriptors)) {
    return descriptors[wasmHash] ?? descriptors[target] ?? null;
  }

  for (const rawJson of descriptors) {
    // Quick parse via validator Layer 1+2 to check wasm_hashes safely
    const res = validateDescriptor(rawJson);
    if (res.document?.wasm_hashes.some((h) => h.toLowerCase() === target)) {
      return rawJson;
    }
  }
  return null;
}

async function resolveWasmDescriptorContext(
  contractId: string,
  functionName: string,
  opts: DescribeOptions,
  riskFlags: RiskFlag[],
): Promise<{
  ctx: ResolvedDescriptorContext | null;
  trust?: AttestationVerificationResult;
  fallbackReason?: string;
  sep48FnSpec?: Sep48FunctionSpec;
}> {
  const wasmHash = opts.contractWasmHashes?.[contractId];
  if (!wasmHash) {
    return { ctx: null, fallbackReason: 'No Wasm hash resolved for contract.' };
  }

  const sep48Spec = normalizeSep48Spec(opts.sep48Specs?.[wasmHash]);
  const sep48FnSpec = sep48Spec?.functions.find((f) => f.name === functionName);

  const rawJson = findRawDescriptorForWasm(wasmHash, opts.descriptors);
  if (!rawJson) {
    return {
      ctx: null,
      fallbackReason: 'No descriptor available for contract Wasm hash.',
      sep48FnSpec,
    };
  }

  const validation = validateDescriptor(rawJson, sep48Spec);
  if (!validation.document || !validation.descriptorSha256) {
    return {
      ctx: null,
      fallbackReason: `Descriptor failed validation: ${validation.issues[0]?.message ?? 'invalid'}`,
      sep48FnSpec,
    };
  }

  let trust: AttestationVerificationResult | undefined;
  if (opts.attestation) {
    trust = await verifyAttestation({
      wasmHash,
      descriptorSha256: validation.descriptorSha256,
      provider: opts.attestation.provider,
      curators: opts.attestation.curators,
      trustedCurators: opts.attestation.trustedCurators,
      cache: opts.attestation.cache,
      cacheTtlMs: opts.attestation.cacheTtlMs,
      skipCache: opts.attestation.skipCache,
    });

    if (trust.state === 'REVOKED_DESCRIPTOR') {
      riskFlags.push(
        revokedDescriptorFlag({
          wasmHash,
          curator: trust.curator,
          descriptorSha256: validation.descriptorSha256,
          reason: trust.reason,
        }),
      );
      return {
        ctx: null,
        trust,
        fallbackReason: trust.reason ?? 'Descriptor revoked on-chain (§6 raw fallback).',
        sep48FnSpec,
      };
    }

    if (trust.state === 'DESCRIPTOR_HASH_MISMATCH') {
      riskFlags.push(
        descriptorHashMismatchFlag({
          wasmHash,
          curator: trust.curator,
          expectedSha256: trust.expectedSha256,
          actualSha256: trust.actualSha256,
          reason: trust.reason,
        }),
      );
      return {
        ctx: null,
        trust,
        fallbackReason: trust.reason ?? 'Descriptor SHA-256 mismatch (§6 raw fallback).',
        sep48FnSpec,
      };
    }
  }

  const fnDescriptor = validation.document.functions[functionName];
  if (!fnDescriptor) {
    return {
      ctx: null,
      trust,
      fallbackReason: `No function descriptor for "${functionName}".`,
      sep48FnSpec,
    };
  }

  if (validation.functionValidity[functionName] === false) {
    const fnIssue = validation.issues.find((i) => i.functionName === functionName);
    return {
      ctx: null,
      trust,
      fallbackReason: `Function descriptor invalid: ${fnIssue?.message ?? 'failed §4.3 validation'}`,
      sep48FnSpec,
    };
  }

  if (!sep48FnSpec) {
    return {
      ctx: null,
      trust,
      fallbackReason: `Missing SEP-48 spec for function "${functionName}" (§4.3).`,
    };
  }

  return {
    ctx: {
      wasmHash,
      rawJson,
      fnDescriptor,
      fnSpec: sep48FnSpec,
      structs: sep48Spec?.structs ?? {},
      trust,
    },
    trust,
    sep48FnSpec,
  };
}

function attachSpecNamesToRawArgs(
  rawArgs: DecodedRawArg[],
  fnSpec?: Sep48FunctionSpec,
): DecodedRawArg[] {
  if (!fnSpec || fnSpec.inputs.length !== rawArgs.length) {
    return rawArgs;
  }
  return rawArgs.map((arg, idx) => ({
    ...arg,
    name: fnSpec.inputs[idx]?.name,
  }));
}

async function renderInvocationWithDescriptor(params: {
  contractId: string;
  functionName: string;
  rawArgs: DecodedRawArg[];
  fnDescriptor: FunctionDescriptor;
  fnSpec: Sep48FunctionSpec;
  structs: Record<string, Sep48StructSpec>;
  isSacBuiltIn: boolean;
  sacTokenMeta?: TokenMetadata;
  isAuthNode: boolean;
  opts: DescribeOptions;
  riskFlags: RiskFlag[];
}): Promise<DescribedInvocation> {
  const {
    contractId,
    functionName,
    rawArgs,
    fnDescriptor,
    fnSpec,
    structs,
    isSacBuiltIn,
    sacTokenMeta,
    isAuthNode,
    opts,
    riskFlags,
  } = params;

  // §6: MAY label host invocation args with spec names, MUST NOT label auth node raw args
  const labeledRawArgs = isAuthNode
    ? rawArgs
    : attachSpecNamesToRawArgs(rawArgs, fnSpec);

  const scVals = rawArgs.map((a) => a.scVal);

  // §4.4 rule 1: argument count MUST equal number of spec inputs
  if (scVals.length !== fnSpec.inputs.length) {
    return {
      mode: 'raw_fallback',
      isSacBuiltIn,
      contractId,
      functionName,
      fields: [],
      omittedParameterCount: 0,
      rawArgs: labeledRawArgs,
      fallbackReason: `Argument count mismatch: expected ${fnSpec.inputs.length}, got ${scVals.length} (§4.4).`,
    };
  }

  const fields = fnDescriptor.fields ?? [];
  const describedFields: DescribedField[] = [];
  const displayedTopLevelInputs = new Set<string>();
  let omittedByBounds = 0;

  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  const expiryThreshold = opts.distantExpiryLedgers ?? DEFAULT_DISTANT_EXPIRY_LEDGERS;

  for (const field of fields) {
    const extracted = extractValueAtPath(
      field.path,
      scVals,
      fnSpec.inputs,
      structs,
      true,
    );

    if (extracted.status === 'omitted') {
      omittedByBounds++;
      continue;
    }

    if (extracted.status === 'error') {
      return {
        mode: 'raw_fallback',
        isSacBuiltIn,
        contractId,
        functionName,
        fields: [],
        omittedParameterCount: 0,
        rawArgs: labeledRawArgs,
        fallbackReason: `Argument check failed on field "${field.label}": ${extracted.reason}`,
      };
    }

    if (!checkScValMatchesType(extracted.value, extracted.specType, 'field')) {
      return {
        mode: 'raw_fallback',
        isSacBuiltIn,
        contractId,
        functionName,
        fields: [],
        omittedParameterCount: 0,
        rawArgs: labeledRawArgs,
        fallbackReason: `SCVal type mismatch on field "${field.label}" (expected ${extracted.specType.kind}, got ${extracted.value.switch().name}).`,
      };
    }

    displayedTopLevelInputs.add(field.path[0]);
    const rawValue = formatScValRaw(extracted.value);
    let formattedValue = rawValue;
    let unscaled = false;
    let unverifiedMetadata = false;
    let tokenMeta: TokenMetadata | undefined;
    let usdEstimate = undefined;

    // Check distant expiry on ledger expiry fields
    const lastSeg = field.path[field.path.length - 1];
    if (typeof lastSeg === 'string' && EXPIRY_FIELD_NAMES.has(lastSeg)) {
      const ledgerVal = scValToBigIntSafe(extracted.value);
      if (ledgerVal !== null && ledgerVal <= BigInt(Number.MAX_SAFE_INTEGER)) {
        const flag = checkDistantExpiryFlag(
          Number(ledgerVal),
          opts.currentLedger,
          expiryThreshold,
          { source: 'field', label: field.label },
        );
        if (flag) riskFlags.push(flag);
      }
    }

    if (field.format === 'amount') {
      const amountVal = scValToBigIntSafe(extracted.value);
      if (amountVal === null) {
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Field "${field.label}" is not an integer SCVal for amount format.`,
        };
      }

      // Check INFINITE_ALLOWANCE risk flag
      const infFlag = checkInfiniteAllowanceFlag(amountVal, {
        contractId,
        functionName,
        label: field.label,
      });
      if (infFlag) riskFlags.push(infFlag);

      // Resolve token contract ID
      let tokenContractId = contractId;
      if (field.token && 'path' in field.token) {
        const tokenExtract = extractValueAtPath(
          field.token.path,
          scVals,
          fnSpec.inputs,
          structs,
          false,
        );
        if (
          tokenExtract.status !== 'ok' ||
          !checkScValMatchesType(tokenExtract.value, tokenExtract.specType, 'token')
        ) {
          return {
            mode: 'raw_fallback',
            isSacBuiltIn,
            contractId,
            functionName,
            fields: [],
            omittedParameterCount: 0,
            rawArgs: labeledRawArgs,
            fallbackReason: `Invalid token.path for field "${field.label}" (§4.4).`,
          };
        }
        tokenContractId = scAddressToStrKey(tokenExtract.value.address());
      }

      if (isSacBuiltIn && tokenContractId === contractId && sacTokenMeta) {
        tokenMeta = sacTokenMeta;
      } else {
        const resolvedToken = await resolveTokenMetadata(tokenContractId, {
          networkPassphrase,
          extraSacAssets: opts.sacAssets,
          curatedTokens: opts.curatedTokens,
          fetchLiveTokenMetadata: opts.fetchLiveTokenMetadata,
        });

        if (resolvedToken.conflict && resolvedToken.conflictDetails) {
          riskFlags.push(
            tokenMetadataConflictFlag({
              contractId: tokenContractId,
              ...resolvedToken.conflictDetails,
            }),
          );
          return {
            mode: 'raw_fallback',
            isSacBuiltIn,
            contractId,
            functionName,
            fields: [],
            omittedParameterCount: 0,
            rawArgs: labeledRawArgs,
            fallbackReason: `Token metadata decimals conflict for ${tokenContractId} (§3.1 check failure).`,
          };
        }

        if (resolvedToken.metadata) {
          tokenMeta = resolvedToken.metadata;
          unverifiedMetadata = resolvedToken.metadata.unverified;
        }
      }

      if (tokenMeta && sanitizeTokenSymbol(tokenMeta.symbol) === null) {
        riskFlags.push(
          nonAsciiTokenSymbolFlag({
            contractId: tokenMeta.contractId,
            rawSymbol: tokenMeta.symbol,
          }),
        );
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Non-ASCII token symbol for ${tokenMeta.contractId} (§3.1 check failure).`,
        };
      }

      const amountRes = formatAmount(
        amountVal,
        tokenMeta ?? {
          contractId: tokenContractId,
          symbol: '',
          decimals: -1,
          source: 'contract',
        },
      );
      formattedValue = amountRes.formatted;
      unscaled = amountRes.unscaled;

      if (opts.reflector?.enabled && tokenMeta && !unscaled) {
        usdEstimate = await getReflectorUsdEstimate(
          tokenMeta.symbol,
          amountVal,
          tokenMeta.decimals,
          {
            fetchPrice: opts.reflector.fetchPrice,
            maxAgeSeconds: opts.reflector.maxAgeSeconds,
            nowSeconds: opts.reflector.nowSeconds,
          },
        );
      }
    } else if (field.format === 'percent') {
      const numVal = scValToBigIntSafe(extracted.value);
      if (numVal === null || field.decimals === undefined) {
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Invalid percent value for field "${field.label}".`,
        };
      }
      formattedValue = formatPercent(numVal, field.decimals);
    } else if (field.format === 'timestamp') {
      const tsVal = scValToBigIntSafe(extracted.value);
      const formatted = tsVal !== null ? formatTimestamp(tsVal) : null;
      if (formatted === null) {
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Timestamp out of RFC 3339 range for field "${field.label}" (§3.2 check failure).`,
        };
      }
      formattedValue = formatted;
    } else if (field.format === 'duration') {
      const durVal = scValToBigIntSafe(extracted.value);
      if (durVal === null) {
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Invalid duration value for field "${field.label}".`,
        };
      }
      formattedValue = formatDuration(durVal);
    } else if (field.format === 'bool') {
      if (extracted.value.switch() !== xdr.ScValType.scvBool()) {
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Invalid bool value for field "${field.label}".`,
        };
      }
      formattedValue = formatBool(
        extracted.value.b(),
        field.true ?? 'True',
        field.false ?? 'False',
      );
    } else if (field.format === 'enum') {
      const enumVal = scValToBigIntSafe(extracted.value);
      const formatted =
        enumVal !== null && field.values ? formatEnum(enumVal, field.values) : null;
      if (formatted === null) {
        return {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId,
          functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: labeledRawArgs,
          fallbackReason: `Unlisted enum value for field "${field.label}" (§3.6 check failure).`,
        };
      }
      formattedValue = formatted;
    }

    describedFields.push({
      label: field.label,
      path: field.path,
      formattedValue,
      rawValue,
      format: field.format,
      unscaled: unscaled || undefined,
      unverifiedMetadata: unverifiedMetadata || undefined,
      token: tokenMeta,
      usdEstimate,
    });
  }

  const omittedTopLevel = fnSpec.inputs.filter(
    (inp) => !displayedTopLevelInputs.has(inp.name),
  ).length;

  let sacAssetDisplay: string | undefined;
  if (isSacBuiltIn && sacTokenMeta) {
    sacAssetDisplay = sacTokenMeta.isNative
      ? 'XLM'
      : `${sacTokenMeta.symbol} (${sacTokenMeta.issuer})`;
  }

  return {
    mode: 'described',
    isSacBuiltIn,
    contractId,
    functionName,
    intent: fnDescriptor.intent,
    fields: describedFields,
    omittedParameterCount: omittedTopLevel + omittedByBounds,
    rawArgs: labeledRawArgs,
    sacAssetDisplay,
  };
}

async function describeAuthNode(
  node: DecodedAuthInvocation,
  entryAuthorizer: string | undefined,
  forceRawDueToLegacyRoot: boolean,
  opts: DescribeOptions,
  riskFlags: RiskFlag[],
): Promise<DescribedAuthNode> {
  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;

  let described: DescribedInvocation;

  if (node.functionType !== 'CONTRACT_FN' || !node.contractId || !node.functionName) {
    described = {
      mode: 'raw_fallback',
      isSacBuiltIn: false,
      contractId: node.contractId ?? '',
      functionName: node.functionName ?? node.functionType,
      fields: [],
      omittedParameterCount: 0,
      rawArgs: node.args,
      fallbackReason: 'Non-contract-fn authorization node rendered raw (§5.2).',
    };
  } else if (forceRawDueToLegacyRoot || !entryAuthorizer) {
    described = {
      mode: 'raw_fallback',
      isSacBuiltIn: false,
      contractId: node.contractId,
      functionName: node.functionName,
      fields: [],
      omittedParameterCount: 0,
      rawArgs: node.args,
      fallbackReason: forceRawDueToLegacyRoot
        ? 'Forced raw by legacy credentials root-only rule (§5.2).'
        : 'No verified entry authorizer (§5.2).',
    };
  } else {
    // Check SAC first, then Wasm descriptor
    const sacMeta = resolveVerifiedSacAsset(
      node.contractId,
      networkPassphrase,
      opts.sacAssets,
    );
    const sacFnDesc = sacMeta ? SAC_BUILTIN_FUNCTIONS[node.functionName] : undefined;
    const sacFnSpec = sacMeta ? SAC_POSITIONAL_SPECS[node.functionName] : undefined;

    let fnDesc: FunctionDescriptor | undefined;
    let fnSpec: Sep48FunctionSpec | undefined;
    let structs: Record<string, Sep48StructSpec> = {};
    let isSacBuiltIn = false;
    let fallbackReason: string | undefined;

    if (sacMeta && sacFnDesc && sacFnSpec) {
      fnDesc = sacFnDesc;
      fnSpec = sacFnSpec;
      isSacBuiltIn = true;
    } else {
      const resolved = await resolveWasmDescriptorContext(
        node.contractId,
        node.functionName,
        opts,
        riskFlags,
      );
      if (resolved.ctx) {
        fnDesc = resolved.ctx.fnDescriptor;
        fnSpec = resolved.ctx.fnSpec;
        structs = resolved.ctx.structs;
      } else {
        fallbackReason = resolved.fallbackReason;
      }
    }

    if (!fnDesc || !fnSpec) {
      described = {
        mode: 'raw_fallback',
        isSacBuiltIn: false,
        contractId: node.contractId,
        functionName: node.functionName,
        fields: [],
        omittedParameterCount: 0,
        rawArgs: node.args,
        fallbackReason: fallbackReason ?? 'No descriptor available for auth node.',
      };
    } else if (!fnDesc.auth) {
      described = {
        mode: 'raw_fallback',
        isSacBuiltIn,
        contractId: node.contractId,
        functionName: node.functionName,
        fields: [],
        omittedParameterCount: 0,
        rawArgs: node.args,
        fallbackReason: 'Function descriptor does not declare `auth` path (§5.2).',
      };
    } else {
      // Verify `auth` path against entryAuthorizer (detects freighter#2196 / require_auth_for_args trap!)
      const scVals = node.args.map((a) => a.scVal);
      if (scVals.length !== fnSpec.inputs.length) {
        riskFlags.push(
          authMismatchFreighter2196Flag({
            contractId: node.contractId,
            functionName: node.functionName,
            expectedAuthorizer: entryAuthorizer,
            reason: `Auth node argument count (${scVals.length}) differs from declared spec (${fnSpec.inputs.length}).`,
          }),
        );
        described = {
          mode: 'raw_fallback',
          isSacBuiltIn,
          contractId: node.contractId,
          functionName: node.functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: node.args,
          fallbackReason: 'Auth node argument count mismatch (freighter#2196 protection).',
        };
      } else {
        const authExtract = extractValueAtPath(
          fnDesc.auth,
          scVals,
          fnSpec.inputs,
          structs,
          false,
        );
        if (
          authExtract.status !== 'ok' ||
          !checkScValMatchesType(authExtract.value, authExtract.specType, 'auth')
        ) {
          riskFlags.push(
            authMismatchFreighter2196Flag({
              contractId: node.contractId,
              functionName: node.functionName,
              expectedAuthorizer: entryAuthorizer,
              reason: 'Auth path did not resolve to a valid account/contract address in auth node.',
            }),
          );
          described = {
            mode: 'raw_fallback',
            isSacBuiltIn,
            contractId: node.contractId,
            functionName: node.functionName,
            fields: [],
            omittedParameterCount: 0,
            rawArgs: node.args,
            fallbackReason: 'Auth path type mismatch in auth node.',
          };
        } else {
          const authArgAddr = scAddressToAuthorizerBase(authExtract.value.address());
          if (authArgAddr !== entryAuthorizer) {
            riskFlags.push(
              authMismatchFreighter2196Flag({
                contractId: node.contractId,
                functionName: node.functionName,
                expectedAuthorizer: entryAuthorizer,
                actualAuthArg: authArgAddr,
                reason: `Address at auth path (${authArgAddr}) does not match entry authorizer (${entryAuthorizer}).`,
              }),
            );
            described = {
              mode: 'raw_fallback',
              isSacBuiltIn,
              contractId: node.contractId,
              functionName: node.functionName,
              fields: [],
              omittedParameterCount: 0,
              rawArgs: node.args,
              fallbackReason: `Auth address mismatch: ${authArgAddr} !== ${entryAuthorizer} (§5.2).`,
            };
          } else {
            described = await renderInvocationWithDescriptor({
              contractId: node.contractId,
              functionName: node.functionName,
              rawArgs: node.args,
              fnDescriptor: fnDesc,
              fnSpec,
              structs,
              isSacBuiltIn,
              sacTokenMeta: sacMeta ?? undefined,
              isAuthNode: true,
              opts,
              riskFlags,
            });
          }
        }
      }
    }
  }

  const subInvocations: DescribedAuthNode[] = [];
  for (const sub of node.subInvocations) {
    subInvocations.push(
      await describeAuthNode(
        sub,
        entryAuthorizer,
        forceRawDueToLegacyRoot,
        opts,
        riskFlags,
      ),
    );
  }

  return {
    invocation: described,
    subInvocations,
  };
}

async function describeAuthEntry(
  entry: DecodedAuthEntry,
  opts: DescribeOptions,
  riskFlags: RiskFlag[],
): Promise<DescribedAuthEntry> {
  const expiryThreshold = opts.distantExpiryLedgers ?? DEFAULT_DISTANT_EXPIRY_LEDGERS;

  if (entry.signatureExpirationLedger !== undefined) {
    const expFlag = checkDistantExpiryFlag(
      entry.signatureExpirationLedger,
      opts.currentLedger,
      expiryThreshold,
      { source: 'credentials' },
    );
    if (expFlag) riskFlags.push(expFlag);
  }

  // First evaluate root node
  const rootEvaluated = await describeAuthNode(
    entry.rootInvocation,
    entry.authorizer,
    false,
    opts,
    riskFlags,
  );

  let finalRoot = rootEvaluated;

  if (entry.isLegacyCredentials) {
    const rootIsDescribed = rootEvaluated.invocation.mode === 'described';
    riskFlags.push(
      legacyAuthCredentialsFlag({
        authorizer: entry.authorizer,
        signatureExpirationLedger: entry.signatureExpirationLedger,
        rootOnlyRuleApplied: !rootIsDescribed,
      }),
    );

    // §5.2 Legacy credentials rule: if root is NOT described, EVERY sub-invocation MUST be raw!
    if (!rootIsDescribed && entry.rootInvocation.subInvocations.length > 0) {
      const rawSubs: DescribedAuthNode[] = [];
      for (const sub of entry.rootInvocation.subInvocations) {
        rawSubs.push(
          await describeAuthNode(sub, entry.authorizer, true, opts, riskFlags),
        );
      }
      finalRoot = {
        invocation: rootEvaluated.invocation,
        subInvocations: rawSubs,
      };
    }
  }

  return {
    credentialsKind: entry.credentialsKind,
    isLegacyCredentials: entry.isLegacyCredentials,
    authorizer: entry.authorizer,
    signatureExpirationLedger: entry.signatureExpirationLedger,
    omittable: entry.omittable,
    root: finalRoot,
  };
}

/**
 * Main Pane core engine entrypoint.
 * Decodes a Soroban TransactionEnvelope (v0, v1, FeeBump) or SEP-43 HashIDPreimage,
 * applies §5.3 SAC rules or 3-layer validated Wasm descriptors, verifies on-chain attestations,
 * evaluates security risk flags, and ALWAYS returns raw arguments alongside any described view.
 */
export async function describe(
  txXdr: string,
  opts: DescribeOptions = {},
): Promise<DescribeResult> {
  const decoded = decodeXdr(txXdr);
  const riskFlags: RiskFlag[] = [];
  const invocations: DescribedInvocation[] = [];
  const authEntries: DescribedAuthEntry[] = [];
  let primaryTrust: AttestationVerificationResult | undefined;

  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  const expiryThreshold = opts.distantExpiryLedgers ?? DEFAULT_DISTANT_EXPIRY_LEDGERS;

  // Handle SEP-43 HashIDPreimage single-entry signing (§5.2)
  if (decoded.kind === 'HASH_ID_PREIMAGE_SOROBAN_AUTH' && decoded.preimageAuth) {
    const pre = decoded.preimageAuth;
    const expFlag = checkDistantExpiryFlag(
      pre.signatureExpirationLedger,
      opts.currentLedger,
      expiryThreshold,
      { source: 'credentials' },
    );
    if (expFlag) riskFlags.push(expFlag);

    if (pre.isLegacy) {
      riskFlags.push(
        legacyAuthCredentialsFlag({
          authorizer: undefined,
          signatureExpirationLedger: pre.signatureExpirationLedger,
          rootOnlyRuleApplied: true,
        }),
      );
    }

    const rootNode = await describeAuthNode(
      pre.invocation,
      pre.authorizer,
      pre.isLegacy,
      opts,
      riskFlags,
    );

    authEntries.push({
      credentialsKind: pre.isLegacy
        ? 'SOROBAN_CREDENTIALS_ADDRESS'
        : 'SOROBAN_CREDENTIALS_ADDRESS_V2',
      isLegacyCredentials: pre.isLegacy,
      authorizer: pre.authorizer,
      signatureExpirationLedger: pre.signatureExpirationLedger,
      omittable: false,
      root: rootNode,
    });

    return {
      specNotice: 'Contract Display Descriptors draft (SEP: To Be Assigned)',
      envelopeKind: decoded.kind,
      invocations,
      authEntries,
      riskFlags: dedupeRiskFlags(riskFlags),
      raw: decoded,
    };
  }

  // Handle TransactionEnvelope operations
  for (const op of decoded.operations) {
    const sacMeta = resolveVerifiedSacAsset(
      op.contractId,
      networkPassphrase,
      opts.sacAssets,
    );
    const sacFnDesc = sacMeta ? SAC_BUILTIN_FUNCTIONS[op.functionName] : undefined;
    const sacFnSpec = sacMeta ? SAC_POSITIONAL_SPECS[op.functionName] : undefined;

    if (sacMeta && sacFnDesc && sacFnSpec) {
      const described = await renderInvocationWithDescriptor({
        contractId: op.contractId,
        functionName: op.functionName,
        rawArgs: op.args,
        fnDescriptor: sacFnDesc,
        fnSpec: sacFnSpec,
        structs: {},
        isSacBuiltIn: true,
        sacTokenMeta: sacMeta,
        isAuthNode: false,
        opts,
        riskFlags,
      });
      invocations.push(described);
    } else {
      const resolved = await resolveWasmDescriptorContext(
        op.contractId,
        op.functionName,
        opts,
        riskFlags,
      );
      if (resolved.trust && !primaryTrust) {
        primaryTrust = resolved.trust;
      }

      if (resolved.ctx) {
        const described = await renderInvocationWithDescriptor({
          contractId: op.contractId,
          functionName: op.functionName,
          rawArgs: op.args,
          fnDescriptor: resolved.ctx.fnDescriptor,
          fnSpec: resolved.ctx.fnSpec,
          structs: resolved.ctx.structs,
          isSacBuiltIn: false,
          isAuthNode: false,
          opts,
          riskFlags,
        });
        invocations.push(described);
      } else {
        invocations.push({
          mode: 'raw_fallback',
          isSacBuiltIn: false,
          contractId: op.contractId,
          functionName: op.functionName,
          fields: [],
          omittedParameterCount: 0,
          rawArgs: attachSpecNamesToRawArgs(op.args, resolved.sep48FnSpec),
          fallbackReason:
            resolved.fallbackReason ?? 'No description available for this call.',
        });
      }
    }

    for (const authEntry of op.authEntries) {
      authEntries.push(await describeAuthEntry(authEntry, opts, riskFlags));
    }
  }

  return {
    specNotice: 'Contract Display Descriptors draft (SEP: To Be Assigned)',
    envelopeKind: decoded.kind,
    sourceAccount: decoded.sourceAccount,
    feeSourceAccount: decoded.feeSourceAccount,
    invocations,
    authEntries,
    trust: primaryTrust,
    riskFlags: dedupeRiskFlags(riskFlags),
    raw: decoded,
  };
}
