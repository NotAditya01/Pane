import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { describe as describeSuite, expect, it } from 'vitest';
import { AttestationCache, verifyAttestation } from '../attestation.js';
import { describe as paneDescribe } from '../describe.js';
import { sha256Utf8Hex } from '../format.js';
import { resolveTokenMetadata } from '../sac.js';
import type { AttestationProvider, OnChainAttestation, Sep48Spec } from '../types.js';

const USER = Keypair.random().publicKey();
const SPENDER = Keypair.random().publicKey();
const TRUSTED_CURATOR = Keypair.random().publicKey();
const UNTRUSTED_CURATOR = Keypair.random().publicKey();
const CUSTOM_CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 0xaa));
const TOKEN_CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 0xbb));
const WASM_HASH = 'a'.repeat(64);
const TESTNET_USDC_ISSUER =
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const TESTNET_USDC_SAC = new Asset('USDC', TESTNET_USDC_ISSUER).contractId(
  Networks.TESTNET,
);
const I128_MAX = (1n << 127n) - 1n;

const CUSTOM_SPEC: Sep48Spec = {
  functions: [
    {
      name: 'claim',
      inputs: [
        { name: 'from', type: { kind: 'address' } },
        { name: 'id', type: { kind: 'u64' } },
      ],
    },
    {
      name: 'deposit',
      inputs: [
        { name: 'user', type: { kind: 'address' } },
        { name: 'token', type: { kind: 'address' } },
        { name: 'amount', type: { kind: 'i128' } },
      ],
    },
  ],
};

const CUSTOM_DESCRIPTOR_JSON = JSON.stringify({
  version: 1,
  wasm_hashes: [WASM_HASH],
  functions: {
    claim: {
      intent: 'Claim reward',
      auth: ['from'],
      fields: [
        { path: ['from'], label: 'From' },
        { path: ['id'], label: 'Reward ID' },
      ],
    },
    deposit: {
      intent: 'Deposit tokens',
      auth: ['user'],
      fields: [
        { path: ['amount'], label: 'Amount', format: 'amount', token: { path: ['token'] } },
        { path: ['user'], label: 'Account' },
      ],
    },
  },
});

const CUSTOM_DESCRIPTOR_SHA = sha256Utf8Hex(CUSTOM_DESCRIPTOR_JSON);

function buildTx(
  contractId: string,
  fnName: string,
  args: xdr.ScVal[],
  authEntries: xdr.SorobanAuthorizationEntry[] = [],
): string {
  const account = new Account(USER, '10');
  const op = Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contractId).toScAddress(),
        functionName: fnName,
        args,
      }),
    ),
    auth: authEntries,
  });
  return new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(30)
    .build()
    .toXDR();
}

describeSuite('Trust allowlist, attestation states, revocation, and skipCache', () => {
  it.each(['revoked', 'blocklisted', 'mismatched'])(
    'ignores %s records from untrusted curators during discovery',
    async (kind) => {
      const provider: AttestationProvider = {
        getAttestation: async (wasmHash, curator) => ({
          wasmHash, curator, ledger: 1, uri: '', revoked: kind === 'revoked',
          descriptorSha256: kind === 'mismatched' ? 'f'.repeat(64) : CUSTOM_DESCRIPTOR_SHA,
        }),
        isHashRevoked: async () => kind === 'blocklisted',
      };
      const opts = {
        wasmHash: WASM_HASH, descriptorSha256: CUSTOM_DESCRIPTOR_SHA, provider,
        curators: [UNTRUSTED_CURATOR], cache: new AttestationCache(),
      };
      expect(await verifyAttestation({ ...opts, trustedCurators: [TRUSTED_CURATOR] }))
        .toMatchObject({ state: 'UNATTESTED_DESCRIPTOR', forceRawFallback: false });
      expect(await verifyAttestation({ ...opts, trustedCurators: opts.curators }))
        .toMatchObject({
          state: kind === 'mismatched' ? 'DESCRIPTOR_HASH_MISMATCH' : 'REVOKED_DESCRIPTOR',
          forceRawFallback: true,
        });
    },
  );

  it('distinguishes TRUSTED_ATTESTATION vs ATTESTED_UNTRUSTED_CURATOR vs UNATTESTED_DESCRIPTOR', async () => {
    const cache = new AttestationCache();

    // 1. Trusted curator -> TRUSTED_ATTESTATION
    const trustedProvider: AttestationProvider = {
      getAttestation: async (_w, c) =>
        c === TRUSTED_CURATOR
          ? {
              curator: c,
              wasmHash: WASM_HASH,
              descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
              uri: 'https://pane.example/d.json',
              ledger: 100,
              revoked: false,
            }
          : null,
      isHashRevoked: async () => false,
    };

    const trustedRes = await verifyAttestation({
      wasmHash: WASM_HASH,
      descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
      provider: trustedProvider,
      curators: [TRUSTED_CURATOR],
      trustedCurators: [TRUSTED_CURATOR],
      cache,
    });
    expect(trustedRes.state).toBe('TRUSTED_ATTESTATION');
    expect(trustedRes.forceRawFallback).toBe(false);

    // 2. Untrusted curator -> ATTESTED_UNTRUSTED_CURATOR (never green!)
    const untrustedProvider: AttestationProvider = {
      getAttestation: async (_w, c) =>
        c === UNTRUSTED_CURATOR
          ? {
              curator: c,
              wasmHash: WASM_HASH,
              descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
              uri: 'https://attacker.example/d.json',
              ledger: 100,
              revoked: false,
            }
          : null,
      isHashRevoked: async () => false,
    };

    const untrustedRes = await verifyAttestation({
      wasmHash: WASM_HASH,
      descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
      provider: untrustedProvider,
      curators: [TRUSTED_CURATOR, UNTRUSTED_CURATOR],
      trustedCurators: [TRUSTED_CURATOR],
      cache,
    });
    expect(untrustedRes.state).toBe('ATTESTED_UNTRUSTED_CURATOR');
    expect(untrustedRes.forceRawFallback).toBe(false);

    // 3. Not found -> UNATTESTED_DESCRIPTOR (renderable)
    const emptyProvider: AttestationProvider = {
      getAttestation: async () => null,
      isHashRevoked: async () => false,
    };
    const unattestedRes = await verifyAttestation({
      wasmHash: WASM_HASH,
      descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
      provider: emptyProvider,
      curators: [TRUSTED_CURATOR],
      trustedCurators: [TRUSTED_CURATOR],
      cache: new AttestationCache(),
    });
    expect(unattestedRes.state).toBe('UNATTESTED_DESCRIPTOR');
    expect(unattestedRes.forceRawFallback).toBe(false);
  });

  it('forces §6 raw fallback on REVOKED_DESCRIPTOR and reflects immediate live flip with skipCache: true', async () => {
    const cache = new AttestationCache();
    let isRevoked = false;

    const liveProvider: AttestationProvider = {
      getAttestation: async (_w, c): Promise<OnChainAttestation | null> => ({
        curator: c,
        wasmHash: WASM_HASH,
        descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
        uri: 'https://pane.example/d.json',
        ledger: isRevoked ? 105 : 100,
        revoked: isRevoked,
      }),
      isHashRevoked: async () => isRevoked,
    };

    const t0 = 1_000_000;
    const before = await verifyAttestation({
      wasmHash: WASM_HASH,
      descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
      provider: liveProvider,
      curators: [TRUSTED_CURATOR],
      trustedCurators: [TRUSTED_CURATOR],
      cache,
      cacheTtlMs: 12_000,
      now: t0,
    });
    expect(before.state).toBe('TRUSTED_ATTESTATION');
    expect(before.fromCache).toBe(false);

    // Flip revoked on-chain!
    isRevoked = true;

    // Without skipCache within TTL -> still cached
    const cached = await verifyAttestation({
      wasmHash: WASM_HASH,
      descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
      provider: liveProvider,
      curators: [TRUSTED_CURATOR],
      trustedCurators: [TRUSTED_CURATOR],
      cache,
      cacheTtlMs: 12_000,
      now: t0 + 2_000,
    });
    expect(cached.fromCache).toBe(true);
    expect(cached.state).toBe('TRUSTED_ATTESTATION');

    // With skipCache: true -> immediately flips to REVOKED_DESCRIPTOR + forceRawFallback
    const fresh = await verifyAttestation({
      wasmHash: WASM_HASH,
      descriptorSha256: CUSTOM_DESCRIPTOR_SHA,
      provider: liveProvider,
      curators: [TRUSTED_CURATOR],
      trustedCurators: [TRUSTED_CURATOR],
      cache,
      cacheTtlMs: 12_000,
      skipCache: true,
      now: t0 + 2_000,
    });
    expect(fresh.fromCache).toBe(false);
    expect(fresh.state).toBe('REVOKED_DESCRIPTOR');
    expect(fresh.forceRawFallback).toBe(true);
  });

  it('forces §6 raw fallback in describe() on REVOKED_DESCRIPTOR and DESCRIPTOR_HASH_MISMATCH', async () => {
    const txXdr = buildTx(CUSTOM_CONTRACT_ID, 'claim', [
      new Address(USER).toScVal(),
      nativeToScVal(1n, { type: 'u64' }),
    ]);

    // Revoked via permanent is_hash_revoked blocklist
    const revokedRes = await paneDescribe(txXdr, {
      contractWasmHashes: { [CUSTOM_CONTRACT_ID]: WASM_HASH },
      descriptors: [CUSTOM_DESCRIPTOR_JSON],
      sep48Specs: { [WASM_HASH]: CUSTOM_SPEC },
      attestation: {
        provider: {
          getAttestation: async () => null,
          isHashRevoked: async () => true,
        },
        curators: [TRUSTED_CURATOR],
        trustedCurators: [TRUSTED_CURATOR],
        skipCache: true,
      },
    });
    expect(revokedRes.invocations[0]!.mode).toBe('raw_fallback');
    expect(revokedRes.trust?.state).toBe('REVOKED_DESCRIPTOR');
    expect(revokedRes.riskFlags.some((f) => f.code === 'REVOKED_DESCRIPTOR')).toBe(true);

    // Hash mismatch
    const mismatchRes = await paneDescribe(txXdr, {
      contractWasmHashes: { [CUSTOM_CONTRACT_ID]: WASM_HASH },
      descriptors: [CUSTOM_DESCRIPTOR_JSON],
      sep48Specs: { [WASM_HASH]: CUSTOM_SPEC },
      attestation: {
        provider: {
          getAttestation: async (_w, c) => ({
            curator: c,
            wasmHash: WASM_HASH,
            descriptorSha256: 'f'.repeat(64),
            uri: 'https://pane.example/d.json',
            ledger: 200,
            revoked: false,
          }),
          isHashRevoked: async () => false,
        },
        curators: [TRUSTED_CURATOR],
        trustedCurators: [TRUSTED_CURATOR],
        skipCache: true,
      },
    });
    expect(mismatchRes.invocations[0]!.mode).toBe('raw_fallback');
    expect(mismatchRes.trust?.state).toBe('DESCRIPTOR_HASH_MISMATCH');
    expect(mismatchRes.riskFlags.some((f) => f.code === 'DESCRIPTOR_HASH_MISMATCH')).toBe(
      true,
    );
  });
});

describeSuite('All 8 Security Risk Flags on targeted fixtures', () => {
  it('1 & 2: Native SAC USDC infinite approve triggers INFINITE_ALLOWANCE and DISTANT_EXPIRY (separate from freighter#2196)', async () => {
    const txXdr = buildTx(TESTNET_USDC_SAC, 'approve', [
      new Address(USER).toScVal(),
      new Address(SPENDER).toScVal(),
      nativeToScVal(I128_MAX, { type: 'i128' }),
      xdr.ScVal.scvU32(5_000_000),
    ]);

    const res = await paneDescribe(txXdr, {
      networkPassphrase: Networks.TESTNET,
      currentLedger: 1_000_000,
    });

    expect(res.invocations[0]!.mode).toBe('described');
    expect(res.invocations[0]!.isSacBuiltIn).toBe(true);
    expect(res.riskFlags.some((f) => f.code === 'INFINITE_ALLOWANCE')).toBe(true);
    expect(res.riskFlags.some((f) => f.code === 'DISTANT_EXPIRY')).toBe(true);
    expect(res.riskFlags.some((f) => f.code === 'AUTH_MISMATCH_FREIGHTER_2196')).toBe(false);
  });

  it('3: Custom Wasm require_auth_for_args trap triggers AUTH_MISMATCH_FREIGHTER_2196 + safe raw fallback', async () => {
    // Function declares claim(from: Address, id: u64), but auth node passes (tokenContract, id)
    const trapAuthEntry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(CUSTOM_CONTRACT_ID).toScAddress(),
            functionName: 'claim',
            args: [
              // Adversarial: first arg is TOKEN_CONTRACT_ID instead of USER!
              Address.fromString(TOKEN_CONTRACT_ID).toScVal(),
              nativeToScVal(77n, { type: 'u64' }),
            ],
          }),
        ),
        subInvocations: [],
      }),
    });

    const txXdr = buildTx(
      CUSTOM_CONTRACT_ID,
      'claim',
      [new Address(USER).toScVal(), nativeToScVal(77n, { type: 'u64' })],
      [trapAuthEntry],
    );

    const res = await paneDescribe(txXdr, {
      contractWasmHashes: { [CUSTOM_CONTRACT_ID]: WASM_HASH },
      descriptors: [CUSTOM_DESCRIPTOR_JSON],
      sep48Specs: { [WASM_HASH]: CUSTOM_SPEC },
    });

    expect(res.riskFlags.some((f) => f.code === 'AUTH_MISMATCH_FREIGHTER_2196')).toBe(true);
    expect(res.authEntries[0]!.root.invocation.mode).toBe('raw_fallback');
    // §6: auth node raw args MUST NOT carry spec-derived parameter names
    expect(res.authEntries[0]!.root.invocation.rawArgs[0]!.name).toBeUndefined();
  });

  it('4: Legacy SOROBAN_CREDENTIALS_ADDRESS triggers LEGACY_AUTH_CREDENTIALS and enforces §5.2 root-only rule', async () => {
    // Undescribed root contract with a SAC transfer sub-invocation under legacy credentials
    const unknownRootContract = StrKey.encodeContract(Buffer.alloc(32, 0xcc));
    const legacyAuthEntry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(USER).toScAddress(),
          nonce: xdr.Int64.fromString('1'),
          signatureExpirationLedger: 200_000,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(unknownRootContract).toScAddress(),
            functionName: 'mystery',
            args: [],
          }),
        ),
        subInvocations: [
          new xdr.SorobanAuthorizedInvocation({
            function:
              xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
                new xdr.InvokeContractArgs({
                  contractAddress: Address.fromString(TESTNET_USDC_SAC).toScAddress(),
                  functionName: 'transfer',
                  args: [
                    new Address(USER).toScVal(),
                    new Address(SPENDER).toScVal(),
                    nativeToScVal(5_0000000n, { type: 'i128' }),
                  ],
                }),
              ),
            subInvocations: [],
          }),
        ],
      }),
    });

    const txXdr = buildTx(unknownRootContract, 'mystery', [], [legacyAuthEntry]);
    const res = await paneDescribe(txXdr, {
      networkPassphrase: Networks.TESTNET,
      currentLedger: 199_000,
    });

    expect(res.riskFlags.some((f) => f.code === 'LEGACY_AUTH_CREDENTIALS')).toBe(true);
    // Root is undescribed -> §5.2 legacy root-only rule forces SAC sub-invocation to raw_fallback too!
    expect(res.authEntries[0]!.root.invocation.mode).toBe('raw_fallback');
    expect(res.authEntries[0]!.root.subInvocations[0]!.invocation.mode).toBe('raw_fallback');
  });

  it('5: Non-ASCII token symbol triggers NON_ASCII_TOKEN_SYMBOL and forces raw fallback (§3.1)', async () => {
    const txXdr = buildTx(CUSTOM_CONTRACT_ID, 'deposit', [
      new Address(USER).toScVal(),
      Address.fromString(TOKEN_CONTRACT_ID).toScVal(),
      nativeToScVal(10_0000000n, { type: 'i128' }),
    ]);

    const res = await paneDescribe(txXdr, {
      contractWasmHashes: { [CUSTOM_CONTRACT_ID]: WASM_HASH },
      descriptors: [CUSTOM_DESCRIPTOR_JSON],
      sep48Specs: { [WASM_HASH]: CUSTOM_SPEC },
      fetchLiveTokenMetadata: async () => ({
        symbol: 'USD\u0421', // Cyrillic homoglyph 'С'
        decimals: 7,
        source: 'contract',
      }),
    });

    expect(res.invocations[0]!.mode).toBe('raw_fallback');
    expect(res.riskFlags.some((f) => f.code === 'NON_ASCII_TOKEN_SYMBOL')).toBe(true);
  });

  it('6: Conflicting token decimals between curated and live source triggers TOKEN_METADATA_CONFLICT in resolveTokenMetadata and describe()', async () => {
    const resolution = await resolveTokenMetadata(TOKEN_CONTRACT_ID, {
      curatedTokens: {
        [TOKEN_CONTRACT_ID]: { symbol: 'TOK', decimals: 7 },
      },
      fetchLiveTokenMetadata: async () => ({
        symbol: 'TOK',
        decimals: 18,
        source: 'contract',
      }),
    });

    expect(resolution.conflict).toBe(true);
    expect(resolution.metadata).toBeNull();
    expect(resolution.conflictDetails).toEqual({ curatedDecimals: 7, liveDecimals: 18 });

    const txXdr = buildTx(CUSTOM_CONTRACT_ID, 'deposit', [
      new Address(USER).toScVal(),
      Address.fromString(TOKEN_CONTRACT_ID).toScVal(),
      nativeToScVal(10_0000000n, { type: 'i128' }),
    ]);

    const res = await paneDescribe(txXdr, {
      contractWasmHashes: { [CUSTOM_CONTRACT_ID]: WASM_HASH },
      descriptors: [CUSTOM_DESCRIPTOR_JSON],
      sep48Specs: { [WASM_HASH]: CUSTOM_SPEC },
      curatedTokens: {
        [TOKEN_CONTRACT_ID]: { symbol: 'TOK', decimals: 7 },
      },
      fetchLiveTokenMetadata: async () => ({
        symbol: 'TOK',
        decimals: 18,
        source: 'contract',
      }),
    });

    expect(res.invocations[0]!.mode).toBe('raw_fallback');
    expect(res.riskFlags.some((f) => f.code === 'TOKEN_METADATA_CONFLICT')).toBe(true);
  });
});
