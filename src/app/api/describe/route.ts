import {
  decodeXdr,
  describe,
  validateDescriptor,
  resolveVerifiedSacAsset,
  type DecodedAuthInvocation,
  type DescribeOptions,
} from '../../../lib/pane-core';
import { fetchReflectorPriceViaRpc } from '../../../lib/pane-core/reflector';
import {
  getLiveAttestationConfig,
  isNetwork,
  networks,
  lookup,
  type Network,
} from '../../../lib/contracts';
import { demos, demoOptions } from '../../../lib/demos';
import { registry } from '../../../lib/registry-fs';

export const runtime = 'nodejs';

async function resolveContracts(
  tx: string,
  network: Network,
  skipCache: boolean,
  descriptor?: string,
) {
  const payload = decodeXdr(tx);
  const ids = new Set<string>();
  function collect(node: DecodedAuthInvocation) {
    if (node.contractId) ids.add(node.contractId);
    node.subInvocations.forEach(collect);
  }
  payload.operations.forEach((op) => {
    ids.add(op.contractId);
    op.authEntries.forEach((entry) => collect(entry.rootInvocation));
  });
  if (payload.preimageAuth) collect(payload.preimageAuth.invocation);
  const hashes: Record<string, string> = {};
  const specs: NonNullable<DescribeOptions['sep48Specs']> = {};
  const custom = [...ids].filter(
    (id) => !resolveVerifiedSacAsset(id, networks[network].passphrase),
  );
  // Bound outbound RPC fan-out. Unresolved nodes remain raw.
  await Promise.all(
    custom.slice(0, 8).map(async (id) => {
      const data = await lookup(id, network).catch(() => null);
      if (data?.wasmHash) {
        hashes[id] = data.wasmHash;
        if (data.spec) specs[data.wasmHash] = data.spec;
      }
    }),
  );
  return {
    contractWasmHashes: hashes,
    sep48Specs: specs,
    descriptors: descriptor ? [descriptor] : registry().map((e) => e.json),
    attestation: getLiveAttestationConfig(network, skipCache),
  };
}

function bad(error: string) {
  return Response.json({ error }, { status: 400 });
}
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      txXdr,
      descriptorJson,
      network = 'testnet',
      skipCache = false,
      demoRevoked = false,
    } = body;
    if (!isNetwork(network) || typeof skipCache !== 'boolean' || typeof demoRevoked !== 'boolean')
      return bad('Invalid network or status options.');
    if (typeof txXdr !== 'string' || txXdr.length > 200000)
      return bad('Expected base64 XDR up to 200,000 characters.');
    const tx = txXdr.replace(/\s/g, '');
    if (!tx || Buffer.from(tx, 'base64').toString('base64') !== tx)
      return bad('Expected base64 XDR.');
    if (
      descriptorJson !== undefined &&
      (typeof descriptorJson !== 'string' ||
        descriptorJson.length > 200000 ||
        !validateDescriptor(descriptorJson).document)
    )
      return bad('Invalid descriptor JSON.');
    const demo = network === 'testnet' ? demos.indexOf(tx) : -1;
    const { passphrase, url, reflector } = networks[network];
    const options =
      demo >= 0
        ? demoOptions(demo, demo === 3 && demoRevoked, skipCache, descriptorJson)
        : await resolveContracts(tx, network, skipCache, descriptorJson);
    const result = await describe(tx, {
      ...options,
      networkPassphrase: passphrase,
      reflector: reflector
        ? {
            enabled: true,
            fetchPrice: (symbol) => fetchReflectorPriceViaRpc(symbol, url, reflector, passphrase),
          }
        : undefined,
    });
    // SDK ScVal objects can contain bigint. Keep their lossless wire encoding.
    return new Response(
      JSON.stringify({ ...result, demo: demo >= 0 ? demo : null }, (key, value) =>
        key === 'scVal' ? value.toXDR('base64') : value,
      ),
      { headers: { 'Content-Type': 'application/json' } },
    );
  } catch {
    return bad('Unable to decode this Soroban transaction or SEP-43 preimage.');
  }
}
