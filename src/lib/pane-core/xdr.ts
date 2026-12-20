import {
  Address,
  StrKey,
  extractBaseAddress,
  scValToBigInt,
  xdr,
} from '@stellar/stellar-sdk';
import type {
  CredentialsKind,
  DecodedAuthEntry,
  DecodedAuthInvocation,
  DecodedInvokeOperation,
  DecodedRawArg,
  DecodedXdrPayload,
  DescriptorPath,
  Sep48Spec,
  Sep48StructSpec,
  Sep48Type,
} from './types.js';
import { isTupleStruct } from './validator.js';

/**
 * Converts a MuxedAccount to its underlying G-address (per §5.2: a muxed account counts as its underlying account).
 */
export function muxedAccountToBaseAddress(muxed: xdr.MuxedAccount): string {
  if (muxed.switch() === xdr.CryptoKeyType.keyTypeMuxedEd25519()) {
    return StrKey.encodeEd25519PublicKey(Buffer.from(muxed.med25519().ed25519()));
  }
  return StrKey.encodeEd25519PublicKey(Buffer.from(muxed.ed25519()));
}

/**
 * Converts an xdr.ScAddress to a SEP-23 strkey (G..., C..., M..., etc.).
 */
export function scAddressToStrKey(scAddr: xdr.ScAddress): string {
  return Address.fromScAddress(scAddr).toString();
}

/**
 * Extracts the underlying base address if the ScAddress is a muxed account, otherwise its strkey.
 */
export function scAddressToAuthorizerBase(scAddr: xdr.ScAddress): string {
  const strkey = scAddressToStrKey(scAddr);
  if (strkey.startsWith('M')) {
    return extractBaseAddress(strkey);
  }
  return strkey;
}

/**
 * Converts any xdr.ScVal to a human-readable raw string (§3.0) without JS Number precision loss.
 */
export function formatScValRaw(val: xdr.ScVal): string {
  const sw = val.switch();
  const T = xdr.ScValType;
  switch (sw) {
    case T.scvBool():
      return val.b() ? 'true' : 'false';
    case T.scvVoid():
      return 'void';
    case T.scvU32():
      return String(val.u32());
    case T.scvI32():
      return String(val.i32());
    case T.scvU64():
      return val.u64().toBigInt().toString(10);
    case T.scvI64():
      return val.i64().toBigInt().toString(10);
    case T.scvTimepoint():
      return val.timepoint().toBigInt().toString(10);
    case T.scvDuration():
      return val.duration().toBigInt().toString(10);
    case T.scvU128():
    case T.scvI128():
    case T.scvU256():
    case T.scvI256():
      return scValToBigInt(val).toString(10);
    case T.scvBytes():
      return `0x${Buffer.from(val.bytes()).toString('hex')}`;
    case T.scvString():
      return val.str().toString('utf8');
    case T.scvSymbol():
      return val.sym().toString('utf8');
    case T.scvAddress():
      return scAddressToStrKey(val.address());
    case T.scvVec(): {
      const elems = val.vec() ?? [];
      return `[${elems.map(formatScValRaw).join(', ')}]`;
    }
    case T.scvMap(): {
      const entries = val.map() ?? [];
      const pairs = entries.map(
        (e) => `${formatScValRaw(e.key())}: ${formatScValRaw(e.val())}`,
      );
      return `{${pairs.join(', ')}}`;
    }
    case T.scvError():
      return `error(${val.error().switch().name})`;
    default:
      return `${sw.name}(${val.toXDR('base64')})`;
  }
}

export function scValToBigIntSafe(val: xdr.ScVal): bigint | null {
  const sw = val.switch();
  const T = xdr.ScValType;
  switch (sw) {
    case T.scvU32():
      return BigInt(val.u32());
    case T.scvI32():
      return BigInt(val.i32());
    case T.scvU64():
      return val.u64().toBigInt();
    case T.scvI64():
      return val.i64().toBigInt();
    case T.scvTimepoint():
      return val.timepoint().toBigInt();
    case T.scvDuration():
      return val.duration().toBigInt();
    case T.scvU128():
    case T.scvI128():
    case T.scvU256():
    case T.scvI256():
      return scValToBigInt(val);
    default:
      return null;
  }
}

function decodeRawArgs(scVals: xdr.ScVal[]): DecodedRawArg[] {
  return scVals.map((scVal, index) => ({
    index,
    scValType: scVal.switch().name,
    rawValue: formatScValRaw(scVal),
    scVal,
  }));
}

function decodeAuthorizedInvocation(
  inv: xdr.SorobanAuthorizedInvocation,
): DecodedAuthInvocation {
  const fn = inv.function();
  const fnSwitch = fn.switch();
  const F = xdr.SorobanAuthorizedFunctionType;

  const subInvocations = inv.subInvocations().map(decodeAuthorizedInvocation);

  if (fnSwitch === F.sorobanAuthorizedFunctionTypeContractFn()) {
    const cfn = fn.contractFn();
    return {
      functionType: 'CONTRACT_FN',
      contractId: scAddressToStrKey(cfn.contractAddress()),
      functionName: cfn.functionName().toString('utf8'),
      args: decodeRawArgs(cfn.args()),
      subInvocations,
    };
  }

  if (fnSwitch === F.sorobanAuthorizedFunctionTypeCreateContractV2HostFn()) {
    return {
      functionType: 'CREATE_CONTRACT_V2',
      args: [],
      subInvocations,
    };
  }

  return {
    functionType: 'CREATE_CONTRACT',
    args: [],
    subInvocations,
  };
}

function decodeAuthEntries(
  entries: xdr.SorobanAuthorizationEntry[],
  opEffectiveSource: string,
  opHasExplicitSource: boolean,
  hostContractFn: xdr.InvokeContractArgs,
): DecodedAuthEntry[] {
  const hostContractFnXdr = hostContractFn.toXDR('base64');

  return entries.map((entry) => {
    const creds = entry.credentials();
    const credsSwitch = creds.switch();
    const C = xdr.SorobanCredentialsType;

    let credentialsKind: CredentialsKind = 'UNKNOWN';
    let isLegacyCredentials = false;
    let authorizer: string | undefined;
    let nonce: string | undefined;
    let signatureExpirationLedger: number | undefined;

    if (credsSwitch === C.sorobanCredentialsSourceAccount()) {
      credentialsKind = 'SOROBAN_CREDENTIALS_SOURCE_ACCOUNT';
      authorizer = opEffectiveSource;
    } else if (credsSwitch === C.sorobanCredentialsAddress()) {
      credentialsKind = 'SOROBAN_CREDENTIALS_ADDRESS';
      isLegacyCredentials = true;
      const addrCreds = creds.address();
      authorizer = scAddressToAuthorizerBase(addrCreds.address());
      nonce = addrCreds.nonce().toBigInt().toString(10);
      signatureExpirationLedger = addrCreds.signatureExpirationLedger();
    } else {
      const name = String(credsSwitch.name ?? '');
      if (name === 'sorobanCredentialsAddressV2') {
        credentialsKind = 'SOROBAN_CREDENTIALS_ADDRESS_V2';
      } else if (name === 'sorobanCredentialsAddressWithDelegates') {
        credentialsKind = 'SOROBAN_CREDENTIALS_ADDRESS_WITH_DELEGATES';
      }
    }

    const rootInvXdr = entry.rootInvocation();
    const rootInvocation = decodeAuthorizedInvocation(rootInvXdr);

    // §5.2 omittable check
    let omittable = false;
    if (
      credentialsKind === 'SOROBAN_CREDENTIALS_SOURCE_ACCOUNT' &&
      !opHasExplicitSource &&
      rootInvXdr.subInvocations().length === 0 &&
      rootInvXdr.function().switch() ===
        xdr.SorobanAuthorizedFunctionType.sorobanAuthorizedFunctionTypeContractFn()
    ) {
      const rootContractFnXdr = rootInvXdr
        .function()
        .contractFn()
        .toXDR('base64');
      omittable = rootContractFnXdr === hostContractFnXdr;
    }

    return {
      credentialsKind,
      isLegacyCredentials,
      authorizer,
      nonce,
      signatureExpirationLedger,
      rootInvocation,
      omittable,
    };
  });
}

function decodeOperations(
  ops: xdr.Operation[],
  txSourceAccount: string,
): DecodedInvokeOperation[] {
  const result: DecodedInvokeOperation[] = [];

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    const body = op.body();
    if (body.switch() !== xdr.OperationType.invokeHostFunction()) {
      continue;
    }
    const invokeOp = body.invokeHostFunctionOp();
    const hostFn = invokeOp.hostFunction();
    if (hostFn.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) {
      continue;
    }

    const opSourceMux = op.sourceAccount();
    const opSource = opSourceMux ? muxedAccountToBaseAddress(opSourceMux) : undefined;
    const effectiveSource = opSource ?? txSourceAccount;

    const invokeContract = hostFn.invokeContract();
    const contractId = scAddressToStrKey(invokeContract.contractAddress());
    const functionName = invokeContract.functionName().toString('utf8');
    const args = decodeRawArgs(invokeContract.args());
    const authEntries = decodeAuthEntries(
      invokeOp.auth(),
      effectiveSource,
      opSource !== undefined,
      invokeContract,
    );

    result.push({
      operationIndex: i,
      operationSource: opSource,
      effectiveSource,
      contractId,
      functionName,
      args,
      authEntries,
    });
  }

  return result;
}

/**
 * Decodes a base64 XDR string representing either:
 *  - TransactionEnvelope (Tx v0, Tx v1, FeeBumpTransaction using INNER tx source per §5.2)
 *  - SEP-43 HashIDPreimage (ENVELOPE_TYPE_SOROBAN_AUTHORIZATION / future address-bound preimage)
 */
export function decodeXdr(base64Xdr: string): DecodedXdrPayload {
  const trimmed = base64Xdr.trim();
  if (!trimmed) {
    throw new Error('Empty XDR input.');
  }

  // First try TransactionEnvelope
  try {
    const env = xdr.TransactionEnvelope.fromXDR(trimmed, 'base64');
    const sw = env.switch();
    const E = xdr.EnvelopeType;

    if (sw === E.envelopeTypeTxV0()) {
      const txV0 = env.v0().tx();
      const sourceAccount = StrKey.encodeEd25519PublicKey(txV0.sourceAccountEd25519());
      return {
        kind: 'TX_V0',
        sourceAccount,
        operations: decodeOperations(txV0.operations(), sourceAccount),
      };
    }

    if (sw === E.envelopeTypeTx()) {
      const txV1 = env.v1().tx();
      const sourceAccount = muxedAccountToBaseAddress(txV1.sourceAccount());
      return {
        kind: 'TX_V1',
        sourceAccount,
        operations: decodeOperations(txV1.operations(), sourceAccount),
      };
    }

    if (sw === E.envelopeTypeTxFeeBump()) {
      const feeBumpTx = env.feeBump().tx();
      const feeSourceAccount = muxedAccountToBaseAddress(feeBumpTx.feeSource());
      const innerTx = feeBumpTx.innerTx().v1().tx();
      // §5.2: For a fee-bump transaction, the inner transaction's source is used, NOT the fee source!
      const innerSourceAccount = muxedAccountToBaseAddress(innerTx.sourceAccount());
      return {
        kind: 'FEE_BUMP',
        sourceAccount: innerSourceAccount,
        feeSourceAccount,
        operations: decodeOperations(innerTx.operations(), innerSourceAccount),
      };
    }
  } catch {
    // Fall through to try HashIdPreimage
  }

  // Try SEP-43 HashIDPreimage
  try {
    const preimage = xdr.HashIdPreimage.fromXDR(trimmed, 'base64');
    const sw = preimage.switch();
    if (sw === xdr.EnvelopeType.envelopeTypeSorobanAuthorization()) {
      const auth = preimage.sorobanAuthorization();
      return {
        kind: 'HASH_ID_PREIMAGE_SOROBAN_AUTH',
        operations: [],
        preimageAuth: {
          preimageType: 'ENVELOPE_TYPE_SOROBAN_AUTHORIZATION',
          networkIdHex: Buffer.from(auth.networkId()).toString('hex'),
          nonce: auth.nonce().toBigInt().toString(10),
          signatureExpirationLedger: auth.signatureExpirationLedger(),
          isLegacy: true,
          invocation: decodeAuthorizedInvocation(auth.invocation()),
        },
      };
    }
    throw new Error(`Unsupported HashIDPreimage type: ${sw.name}`);
  } catch (err) {
    throw new Error(
      `Failed to decode XDR as TransactionEnvelope or HashIDPreimage: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

// --- §4.4 Path Traversal & Argument Type Checking ---

export type PathExtractionResult =
  | { status: 'ok'; value: xdr.ScVal; specType: Sep48Type }
  | { status: 'omitted' }
  | { status: 'error'; reason: string };

/**
 * Traverses `args` following `path` according to §4.4 rules.
 * - `allowVecOmit`: true for field paths (§4.4 rule 3), false for `token.path` and `auth`.
 */
export function extractValueAtPath(
  path: DescriptorPath,
  args: xdr.ScVal[],
  inputSpecs: Sep48Spec['functions'][number]['inputs'],
  structs: Record<string, Sep48StructSpec>,
  allowVecOmit: boolean,
): PathExtractionResult {
  const [first, ...rest] = path;
  const inputIdx = inputSpecs.findIndex((inp) => inp.name === first);
  if (inputIdx < 0 || inputIdx >= args.length) {
    return { status: 'error', reason: `Input "${first}" not found in arguments.` };
  }

  let currentVal: xdr.ScVal = args[inputIdx]!;
  let currentType: Sep48Type = inputSpecs[inputIdx]!.type;

  for (const seg of rest) {
    if (typeof seg === 'number') {
      if (currentVal.switch() !== xdr.ScValType.scvVec()) {
        return {
          status: 'error',
          reason: `Expected SCV_VEC at index ${seg}, got ${currentVal.switch().name}.`,
        };
      }
      const vec = currentVal.vec() ?? [];

      if (currentType.kind === 'vec') {
        const idx = seg < 0 ? vec.length + seg : seg;
        if (idx < 0 || idx >= vec.length) {
          if (allowVecOmit) return { status: 'omitted' };
          return {
            status: 'error',
            reason: `Vector index ${seg} out of bounds (length ${vec.length}).`,
          };
        }
        currentVal = vec[idx]!;
        currentType = currentType.elementType;
      } else if (currentType.kind === 'tuple') {
        const arity = currentType.valueTypes.length;
        if (vec.length !== arity) {
          return {
            status: 'error',
            reason: `Tuple length mismatch: expected ${arity}, got ${vec.length}.`,
          };
        }
        const idx = seg < 0 ? arity + seg : seg;
        if (idx < 0 || idx >= arity) {
          return { status: 'error', reason: `Tuple index ${seg} out of bounds.` };
        }
        currentVal = vec[idx]!;
        currentType = currentType.valueTypes[idx]!;
      } else if (currentType.kind === 'udt') {
        const st = structs[currentType.name];
        if (!st || !isTupleStruct(st)) {
          return {
            status: 'error',
            reason: `UDT "${currentType.name}" is not a tuple struct.`,
          };
        }
        const arity = st.fields.length;
        if (vec.length !== arity) {
          return {
            status: 'error',
            reason: `Tuple struct "${currentType.name}" length mismatch: expected ${arity}, got ${vec.length}.`,
          };
        }
        const idx = seg < 0 ? arity + seg : seg;
        if (idx < 0 || idx >= arity) {
          return { status: 'error', reason: `Tuple struct index ${seg} out of bounds.` };
        }
        currentVal = vec[idx]!;
        currentType = st.fields[idx]!.type;
      } else {
        return {
          status: 'error',
          reason: `Cannot index into non-sequence spec type "${currentType.kind}".`,
        };
      }
    } else {
      // String segment -> struct member in SCV_MAP
      if (currentVal.switch() !== xdr.ScValType.scvMap()) {
        return {
          status: 'error',
          reason: `Expected SCV_MAP for struct member "${seg}", got ${currentVal.switch().name}.`,
        };
      }
      if (currentType.kind !== 'udt') {
        return {
          status: 'error',
          reason: `Expected struct UDT for member "${seg}", got "${currentType.kind}".`,
        };
      }
      const st = structs[currentType.name];
      if (!st || isTupleStruct(st)) {
        return {
          status: 'error',
          reason: `Struct "${currentType.name}" is missing or is a tuple struct.`,
        };
      }
      const memberSpec = st.fields.find((f) => f.name === seg);
      if (!memberSpec) {
        return {
          status: 'error',
          reason: `Struct "${currentType.name}" has no member "${seg}".`,
        };
      }
      const entries = currentVal.map() ?? [];
      const found = entries.find(
        (e) =>
          e.key().switch() === xdr.ScValType.scvSymbol() &&
          e.key().sym().toString('utf8') === seg,
      );
      if (!found) {
        // §4.4 + CAP-86: sparse struct map may omit empty `option` member -> SCV_VOID
        if (memberSpec.type.kind === 'option') {
          currentVal = xdr.ScVal.scvVoid();
          currentType = memberSpec.type;
        } else {
          return {
            status: 'error',
            reason: `Missing required struct member "${seg}" in SCV_MAP.`,
          };
        }
      } else {
        currentVal = found.val();
        currentType = memberSpec.type;
      }
    }
  }

  return { status: 'ok', value: currentVal, specType: currentType };
}

/**
 * §4.4 rule 4: Checks that an ScVal matches the required form for a spec type / role.
 */
export function checkScValMatchesType(
  val: xdr.ScVal,
  specType: Sep48Type,
  role: 'field' | 'token' | 'auth',
): boolean {
  const sw = val.switch();
  const T = xdr.ScValType;
  const A = xdr.ScAddressType;

  if (role === 'token') {
    return (
      sw === T.scvAddress() &&
      val.address().switch() === A.scAddressTypeContract()
    );
  }

  if (role === 'auth') {
    if (sw !== T.scvAddress()) return false;
    const addrType = val.address().switch();
    return (
      addrType === A.scAddressTypeAccount() ||
      addrType === A.scAddressTypeContract()
    );
  }

  switch (specType.kind) {
    case 'u32':
      return sw === T.scvU32();
    case 'i32':
      return sw === T.scvI32();
    case 'u64':
      return sw === T.scvU64();
    case 'i64':
      return sw === T.scvI64();
    case 'u128':
      return sw === T.scvU128();
    case 'i128':
      return sw === T.scvI128();
    case 'timepoint':
      return sw === T.scvTimepoint();
    case 'duration':
      return sw === T.scvDuration();
    case 'bool':
      return sw === T.scvBool();
    case 'address': {
      if (sw !== T.scvAddress()) return false;
      const addrType = val.address().switch();
      return (
        addrType === A.scAddressTypeAccount() ||
        addrType === A.scAddressTypeContract()
      );
    }
    case 'muxed_address': {
      if (sw !== T.scvAddress()) return false;
      const addrType = val.address().switch();
      return (
        addrType === A.scAddressTypeAccount() ||
        addrType === A.scAddressTypeContract() ||
        addrType === A.scAddressTypeMuxedAccount()
      );
    }
    default:
      // §4.4: A field whose path ends at any other spec type is not checked.
      return true;
  }
}
