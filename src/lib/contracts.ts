import { contract, rpc, StrKey, Networks, xdr, Address } from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { createSorobanAttestationProvider, parseSep48Entries } from './pane-core';

export const DEFAULT_TESTNET_PANE_REGISTRY_ID =
  'CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H';
export const DEFAULT_TESTNET_TRUSTED_CURATOR =
  'GAMVHCVOOI52NWRB5XZVEP25IDVZ6WZEAD4LEGUOS4C5B4EBVSCXJE74';
export const DEFAULT_REFLECTOR_ORACLE_TESTNET =
  'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63';
export const DEFAULT_REFLECTOR_ORACLE_MAINNET =
  'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';

export const networks = {
  testnet: {
    url: process.env.STELLAR_TESTNET_RPC || 'https://soroban-testnet.stellar.org',
    passphrase: Networks.TESTNET,
    reflector:
      process.env.REFLECTOR_ORACLE_TESTNET ||
      process.env.REFLECTOR_TESTNET_ID ||
      DEFAULT_REFLECTOR_ORACLE_TESTNET,
  },
  mainnet: {
    url: process.env.STELLAR_MAINNET_RPC || 'https://mainnet.sorobanrpc.com',
    passphrase: Networks.PUBLIC,
    reflector:
      process.env.REFLECTOR_ORACLE_MAINNET ||
      process.env.REFLECTOR_MAINNET_ID ||
      DEFAULT_REFLECTOR_ORACLE_MAINNET,
  },
};
export type Network = keyof typeof networks;
export function isNetwork(n: unknown): n is Network {
  return n === 'testnet' || n === 'mainnet';
}
export function validId(id: string) {
  return /^[a-f0-9]{64}$/i.test(id) || StrKey.isValidContract(id);
}

export function getPaneRegistryContractId(network: Network): string | undefined {
  if (network === 'testnet') {
    const id =
      process.env.PANE_REGISTRY_CONTRACT_ID ||
      process.env.NEXT_PUBLIC_PANE_REGISTRY_CONTRACT_ID ||
      DEFAULT_TESTNET_PANE_REGISTRY_ID;
    return id && StrKey.isValidContract(id) ? id : undefined;
  }
  const mainnetId = process.env.PANE_REGISTRY_MAINNET_CONTRACT_ID;
  return mainnetId && StrKey.isValidContract(mainnetId) ? mainnetId : undefined;
}

export function getTrustedCurators(network: Network): string[] {
  const configured = (process.env.PANE_TRUSTED_CURATORS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s));
  if (configured.length > 0) return configured;
  return network === 'testnet' ? [DEFAULT_TESTNET_TRUSTED_CURATOR] : [];
}

export function getLiveAttestationConfig(network: Network, skipCache: boolean) {
  const contractId = getPaneRegistryContractId(network);
  const trustedCurators = getTrustedCurators(network);
  if (!contractId || trustedCurators.length === 0) return undefined;
  const { url, passphrase } = networks[network];
  return {
    provider: createSorobanAttestationProvider({
      rpcUrl: url,
      contractId,
      networkPassphrase: passphrase,
    }),
    curators: trustedCurators,
    trustedCurators,
    skipCache,
  };
}

export async function lookup(id: string, network: Network) {
  const server = new rpc.Server(networks[network].url, { timeout: 6000 });
  let wasmHash = id.toLowerCase();
  if (StrKey.isValidContract(id)) {
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(id).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent(),
      }),
    );
    const instance = (await server.getLedgerEntries(key)).entries[0];
    if (!instance) return null;
    const executable = instance.val.contractData().val().instance().executable();
    if (executable.switch() === xdr.ContractExecutableType.contractExecutableStellarAsset())
      return { id, network, sep48: 'Native SAC', wasmHash: null, spec: null };
    wasmHash = executable.wasmHash().toString('hex');
  }
  const codeKey = xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, 'hex') }),
  );
  const entry = (await server.getLedgerEntries(codeKey)).entries[0];
  if (!entry) return null;
  const bytes = entry.val.contractCode().code();
  if (createHash('sha256').update(bytes).digest('hex') !== wasmHash)
    throw Error('Unexpected Wasm bytes');
  let spec = null;
  try {
    spec = parseSep48Entries(contract.Spec.fromWasm(bytes).entries);
  } catch {
    /* missing or unsupported contractspecv0 */
  }
  return { id, network, wasmHash, spec, sep48: spec ? 'Available' : 'Missing or unreadable' };
}
