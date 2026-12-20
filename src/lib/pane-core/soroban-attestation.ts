import {
  Account,
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import type { AttestationProvider, OnChainAttestation } from './types.js';

export interface SorobanAttestationProviderOptions {
  rpcUrl: string;
  contractId: string;
  networkPassphrase: string;
  timeoutMs?: number;
  /** Optional simulation override for deterministic unit tests. */
  simulate?: (tx: ReturnType<TransactionBuilder['build']>) => Promise<xdr.ScVal | null>;
}

/**
 * Decodes `Option<Attestation>` returned by `pane-registry::get(wasm_hash, curator)`.
 * Soroban encodes `Option::None` as `scvVoid` and `Option::Some(Attestation)` as a struct map.
 */
export function decodeAttestationScVal(
  retval: xdr.ScVal | null | undefined,
  wasmHash: string,
  curator: string,
): OnChainAttestation | null {
  if (!retval || retval.switch() === xdr.ScValType.scvVoid()) {
    return null;
  }
  if (retval.switch() !== xdr.ScValType.scvMap()) {
    return null;
  }

  let descriptorSha256: string | null = null;
  let uri: string | null = null;
  let ledger: number | null = null;
  let revoked: boolean | null = null;

  for (const entry of retval.map() ?? []) {
    if (entry.key().switch() !== xdr.ScValType.scvSymbol()) continue;
    const key = entry.key().sym().toString('utf8');
    const val = entry.val();
    if (key === 'descriptor_sha256' && val.switch() === xdr.ScValType.scvBytes()) {
      descriptorSha256 = Buffer.from(val.bytes()).toString('hex').toLowerCase();
    } else if (key === 'uri' && val.switch() === xdr.ScValType.scvString()) {
      uri = val.str().toString('utf8');
    } else if (key === 'ledger' && val.switch() === xdr.ScValType.scvU32()) {
      ledger = val.u32();
    } else if (key === 'revoked' && val.switch() === xdr.ScValType.scvBool()) {
      revoked = val.b();
    }
  }

  if (descriptorSha256 === null || uri === null || ledger === null || revoked === null) {
    return null;
  }

  return {
    curator,
    wasmHash: wasmHash.toLowerCase(),
    descriptorSha256,
    uri,
    ledger,
    revoked,
  };
}

/**
 * Decodes `bool` returned by `pane-registry::is_hash_revoked(curator, descriptor_sha256)`.
 */
export function decodeBoolScVal(retval: xdr.ScVal | null | undefined): boolean {
  if (!retval || retval.switch() !== xdr.ScValType.scvBool()) {
    return false;
  }
  return retval.b();
}

function isHex32(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}

/**
 * Read-only Soroban RPC `AttestationProvider` backed by a deployed `pane-registry` contract.
 * Uses `simulateTransaction` only (never signs or submits transactions).
 */
export function createSorobanAttestationProvider(
  opts: SorobanAttestationProviderOptions,
): AttestationProvider {
  const { rpcUrl, contractId, networkPassphrase, timeoutMs = 6000, simulate } = opts;

  async function callReadOnly(fn: string, ...args: xdr.ScVal[]): Promise<xdr.ScVal | null> {
    const contract = new Contract(contractId);
    const dummy = Keypair.random();
    const tx = new TransactionBuilder(new Account(dummy.publicKey(), '0'), {
      fee: '100',
      networkPassphrase,
    })
      .addOperation(contract.call(fn, ...args))
      .setTimeout(30)
      .build();

    if (simulate) {
      return simulate(tx);
    }

    const server = new rpc.Server(rpcUrl, { timeout: timeoutMs });
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) {
      return null;
    }
    return sim.result.retval;
  }

  return {
    async getAttestation(wasmHash: string, curator: string): Promise<OnChainAttestation | null> {
      if (!isHex32(wasmHash)) return null;
      try {
        const retval = await callReadOnly(
          'get',
          xdr.ScVal.scvBytes(Buffer.from(wasmHash, 'hex')),
          Address.fromString(curator).toScVal(),
        );
        return decodeAttestationScVal(retval, wasmHash, curator);
      } catch {
        return null;
      }
    },

    async isHashRevoked(curator: string, descriptorSha256: string): Promise<boolean> {
      if (!isHex32(descriptorSha256)) return false;
      try {
        const retval = await callReadOnly(
          'is_hash_revoked',
          Address.fromString(curator).toScVal(),
          xdr.ScVal.scvBytes(Buffer.from(descriptorSha256, 'hex')),
        );
        return decodeBoolScVal(retval);
      } catch {
        return false;
      }
    },
  };
}
