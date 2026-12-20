import {
  Account,
  Address,
  Asset,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { AttestationCache, parseSep48Entries, type DescribeOptions } from './pane-core';
import { registry } from './registry-fs';
import entries from './m1-spec.json';

// contract.Spec.fromWasm(M1 release bytes).entries, encoded individually as base64.
export const localSpec = parseSep48Entries(
  entries.map((e) => xdr.ScSpecEntry.fromXDR(e, 'base64')),
);
const local = registry().find((e) => e.file === 'pane-registry.json')!;
export const localHash = local.wasmHash;
const user = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1));
const other = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2));
const instance = StrKey.encodeContract(Buffer.alloc(32, 3));
const sac = new Asset(
  'USDC',
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
).contractId(Networks.TESTNET);
const uri = 'git:registry/descriptors/pane-registry.json';
const address = (id: string) => Address.fromString(id).toScVal();
const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
const args = [
  address(user),
  bytes(localHash),
  bytes(local.descriptor_sha256),
  xdr.ScVal.scvString(uri),
];

function fixture(sequence: number, id: string, fn: string, values: xdr.ScVal[], auth = values) {
  const op = new Contract(id).call(fn, ...values);
  op.body()
    .invokeHostFunctionOp()
    .auth([
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({
              contractAddress: Address.fromString(id).toScAddress(),
              functionName: fn,
              args: auth,
            }),
          ),
          subInvocations: [],
        }),
      }),
    ]);
  return new TransactionBuilder(new Account(user, String(sequence)), {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(0)
    .build()
    .toXDR();
}
export const demos = [
  fixture(1, instance, 'register', args),
  fixture(2, sac, 'approve', [
    address(user),
    address(other),
    nativeToScVal((1n << 127n) - 1n, { type: 'i128' }),
    xdr.ScVal.scvU32(5000000),
  ]),
  fixture(3, instance, 'register', args, [address(other), ...args.slice(1)]),
  fixture(4, instance, 'register', args),
];
export function demoOptions(
  index: number,
  revoked: boolean,
  skipCache: boolean,
  json?: string,
): DescribeOptions {
  if (index === 1) return { currentLedger: 1000000 };
  // Isolate the two fixtures and never persist per-request simulation decisions.
  const curator = index === 3 ? other : user;
  return {
    contractWasmHashes: { [instance]: localHash },
    sep48Specs: { [localHash]: localSpec },
    descriptors: [json ?? local.json],
    attestation:
      index === 2
        ? undefined
        : {
            curators: [curator],
            trustedCurators: [curator],
            skipCache,
            cache: new AttestationCache(),
            provider: {
              getAttestation: async () => ({
                wasmHash: localHash,
                curator,
                descriptorSha256: local.descriptor_sha256,
                uri,
                ledger: 1,
                revoked,
              }),
              isHashRevoked: async () => revoked,
            },
          },
  };
}
