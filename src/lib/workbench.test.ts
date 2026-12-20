import { expect, it } from 'vitest';
import { Networks, xdr } from '@stellar/stellar-sdk';
import { POST } from '../app/api/describe/route';
import { demos, localHash } from './demos';
import { validate } from '../app/studio/validate';
import { registry } from './registry-fs';
import {
  DEFAULT_TESTNET_PANE_REGISTRY_ID,
  DEFAULT_TESTNET_TRUSTED_CURATOR,
  getLiveAttestationConfig,
} from './contracts';
import {
  formatProvenanceStatus,
  formatReflectorUsdDisplay,
  PANE_TESTNET_REGISTRY_ID,
} from './display';
import {
  createSorobanAttestationProvider,
  decodeAttestationScVal,
  decodeBoolScVal,
} from './pane-core';
const preview = async (txXdr: string, demoRevoked = false) =>
  POST(
    new Request('http://localhost/api/describe', {
      method: 'POST',
      body: JSON.stringify({ txXdr, demoRevoked, skipCache: true }),
    }),
  );
it('binds trust to the local release fixture and its exact UTF-8 bytes', async () => {
  const entry = registry().find((e) => e.wasmHash === localHash)!;
  expect(await validate(entry.json)).toMatchObject({
    issues: [],
    source: 'Local M1',
    hash: entry.descriptor_sha256,
  });
  const res = await (await preview(demos[0]!)).json();
  expect(res.trust?.state).toBe('TRUSTED_ATTESTATION');
  expect(res.invocations[0].mode).toBe('described');
  expect(res.authEntries[0].root.invocation.mode).toBe('described');
});
it('separates SAC and auth risks', async () => {
  const sac = await (await preview(demos[1]!)).json();
  expect(sac.riskFlags.map((r: { code: string }) => r.code)).toContain('INFINITE_ALLOWANCE');
  const trap = await (await preview(demos[2]!)).json();
  expect(trap.riskFlags[0].code).toBe('AUTH_MISMATCH_FREIGHTER_2196');
  expect(trap.authEntries[0].root.invocation.mode).toBe('raw_fallback');
});
it('simulates revocation and rejects malformed input', async () => {
  expect((await (await preview(demos[3]!)).json()).trust.state).toBe('TRUSTED_ATTESTATION');
  expect((await (await preview(demos[3]!, true)).json()).trust.state).toBe('REVOKED_DESCRIPTOR');
  expect((await preview('oops')).status).toBe(400);
});

it('does not transfer demo trust to edited descriptor bytes', async () => {
  const local = registry().find((e) => e.wasmHash === localHash)!;
  const res = await POST(
    new Request('http://localhost/api/describe', {
      method: 'POST',
      body: JSON.stringify({ txXdr: demos[0], descriptorJson: local.json + ' ' }),
    }),
  );
  const result = await res.json();
  expect(result.trust.state).toBe('DESCRIPTOR_HASH_MISMATCH');
  expect(result.invocations[0].mode).toBe('raw_fallback');
});

it('keeps registry hashes tied to exact bytes and reports missing spec separately', async () => {
  const entries = registry();
  expect(entries.every((e) => e.layer1 && e.layer2)).toBe(true);
  const escrow = entries.find((e) => e.file === 'trustless-work-escrow.json')!;
  expect(escrow.status).toBe('verified_testnet_live_lookup');
  expect(await validate(escrow.json)).toMatchObject({
    source: null,
    hash: escrow.descriptor_sha256,
  });
  const bad = await validate('{"version":1,"version":2}');
  expect(bad.issues[0]?.code).toBe('DUPLICATE_JSON_KEY');
});

it('decodes Soroban attestation ScVals and passes skipCache through live config', async () => {
  const wasmHash = '38c42f5476192aabe5ae14aa773231a6e08c013ce4683aa387f2dc9e69376474';
  const descHash = '66c3ac622a2e39ec452fb5205a60ba66e67de678c512f6afffa23fdc986eee44';
  const uri = 'https://raw.githubusercontent.com/NotAditya01/pane/main/registry/descriptors/trustless-work-escrow.json';

  expect(decodeAttestationScVal(xdr.ScVal.scvVoid(), wasmHash, DEFAULT_TESTNET_TRUSTED_CURATOR)).toBeNull();
  expect(decodeBoolScVal(xdr.ScVal.scvBool(true))).toBe(true);
  expect(decodeBoolScVal(xdr.ScVal.scvBool(false))).toBe(false);

  const mapVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('descriptor_sha256'),
      val: xdr.ScVal.scvBytes(Buffer.from(descHash, 'hex')),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('ledger'),
      val: xdr.ScVal.scvU32(6348354),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('revoked'),
      val: xdr.ScVal.scvBool(false),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('uri'),
      val: xdr.ScVal.scvString(uri),
    }),
  ]);

  const provider = createSorobanAttestationProvider({
    rpcUrl: 'https://soroban-testnet.stellar.org',
    contractId: DEFAULT_TESTNET_PANE_REGISTRY_ID,
    networkPassphrase: Networks.TESTNET,
    simulate: async (tx) => {
      const op0 = tx.toEnvelope().v1().tx().operations()[0];
      const fnName = op0
        ? op0.body().invokeHostFunctionOp().hostFunction().invokeContract().functionName().toString('utf8')
        : '';
      return fnName === 'get' ? mapVal : xdr.ScVal.scvBool(true);
    },
  });

  expect(await provider.getAttestation(wasmHash, DEFAULT_TESTNET_TRUSTED_CURATOR)).toEqual({
    curator: DEFAULT_TESTNET_TRUSTED_CURATOR,
    wasmHash,
    descriptorSha256: descHash,
    uri,
    ledger: 6348354,
    revoked: false,
  });
  expect(await provider.isHashRevoked(DEFAULT_TESTNET_TRUSTED_CURATOR, descHash)).toBe(true);

  const cfgSkip = getLiveAttestationConfig('testnet', true);
  const cfgCached = getLiveAttestationConfig('testnet', false);
  expect(cfgSkip?.skipCache).toBe(true);
  expect(cfgCached?.skipCache).toBe(false);
  expect(cfgSkip?.trustedCurators).toEqual([DEFAULT_TESTNET_TRUSTED_CURATOR]);
});

it('rejects unsupported networks and malformed parameters before RPC', async () => {
  const { GET } = await import('../app/api/contract/[id]/route');
  const params = Promise.resolve({ id: localHash });
  expect((await GET(new Request('http://localhost/?network=other'), { params })).status).toBe(400);
  expect(
    (await GET(new Request('http://localhost/'), { params: Promise.resolve({ id: 'CINVALID' }) }))
      .status,
  ).toBe(400);
  for (const body of [
    { network: 'devnet' },
    { skipCache: 'true' },
    { demoRevoked: 1 },
    { descriptorJson: '{}' },
  ]) {
    const response = await POST(
      new Request('http://localhost/', {
        method: 'POST',
        body: JSON.stringify({ txXdr: demos[0], ...body }),
      }),
    );
    expect(response.status).toBe(400);
  }
});

it('formats provenance badges cleanly and caps infinite-allowance Reflector USD display', () => {
  expect(PANE_TESTNET_REGISTRY_ID).toBe(DEFAULT_TESTNET_PANE_REGISTRY_ID);

  expect(formatProvenanceStatus('verified_testnet_live_lookup')).toMatchObject({
    label: 'Verified Testnet lookup',
    tone: 'good',
  });
  expect(formatProvenanceStatus('local_build_m1_release_wasm')).toMatchObject({
    label: 'Local M1 build',
    tone: 'neutral',
  });
  expect(formatProvenanceStatus('placeholder_pending_live_lookup')).toMatchObject({
    label: 'Placeholder · lookup pending',
    tone: 'warn',
  });
  expect(formatProvenanceStatus('spec_reference_mainnet_2026_11_02')).toMatchObject({
    label: 'Draft reference',
    tone: 'neutral',
  });
  expect(formatProvenanceStatus('custom_future_status').label).toBe('Custom future status');

  const inf = formatReflectorUsdDisplay('17011860407795035084058214733738.74', {
    isInfiniteAllowance: true,
  });
  expect(inf.isUnlimited).toBe(true);
  expect(inf.headline).toBe('Unlimited (> $10³⁰ · Reflector estimate)');
  expect(inf.exactFormatted).toBe('$17,011,860,407,795,035,084,058,214,733,738.74');

  const normal = formatReflectorUsdDisplay('12345.67');
  expect(normal.isUnlimited).toBe(false);
  expect(normal.headline).toBe('$12,345.67 · Reflector estimate');
});
