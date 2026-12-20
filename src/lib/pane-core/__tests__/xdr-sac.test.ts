import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { describe as describeSuite, expect, it } from 'vitest';
import { describe as paneDescribe } from '../describe.js';
import { decodeXdr } from '../xdr.js';

const INNER_SOURCE = Keypair.random().publicKey();
const FEE_SOURCE = Keypair.random().publicKey();
const RECIPIENT = Keypair.random().publicKey();
const SPENDER = Keypair.random().publicKey();

const TESTNET_XLM_SAC = Asset.native().contractId(Networks.TESTNET);
const TESTNET_USDC_ISSUER =
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const TESTNET_USDC_SAC = new Asset('USDC', TESTNET_USDC_ISSUER).contractId(
  Networks.TESTNET,
);

function buildInvokeTxV1Xdr(
  sourcePub: string,
  contractId: string,
  fnName: string,
  args: xdr.ScVal[],
  authEntries: xdr.SorobanAuthorizationEntry[] = [],
): string {
  const account = new Account(sourcePub, '100');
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

  const tx = new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(30)
    .build();

  return tx.toXDR();
}

describeSuite('XDR decoding (Tx v0, Tx v1, FeeBump, SEP-43 HashIDPreimage)', () => {
  it('decodes Tx v1 with raw arguments always present (§5.1 & §6)', () => {
    const txXdr = buildInvokeTxV1Xdr(INNER_SOURCE, TESTNET_XLM_SAC, 'transfer', [
      new Address(INNER_SOURCE).toScVal(),
      new Address(RECIPIENT).toScVal(),
      nativeToScVal(10_0000000n, { type: 'i128' }),
    ]);

    const decoded = decodeXdr(txXdr);
    expect(decoded.kind).toBe('TX_V1');
    expect(decoded.sourceAccount).toBe(INNER_SOURCE);
    expect(decoded.operations).toHaveLength(1);
    expect(decoded.operations[0]!.contractId).toBe(TESTNET_XLM_SAC);
    expect(decoded.operations[0]!.functionName).toBe('transfer');
    expect(decoded.operations[0]!.args).toHaveLength(3);
  });

  it('decodes Tx v0 envelope', () => {
    const rawKey = Keypair.fromPublicKey(INNER_SOURCE).rawPublicKey();
    const invokeOp = Operation.invokeHostFunction({
      func: xdr.HostFunction.hostFunctionTypeInvokeContract(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(TESTNET_XLM_SAC).toScAddress(),
          functionName: 'burn',
          args: [
            new Address(INNER_SOURCE).toScVal(),
            nativeToScVal(5_0000000n, { type: 'i128' }),
          ],
        }),
      ),
      auth: [],
    });

    const txV0 = new xdr.TransactionV0({
      sourceAccountEd25519: rawKey,
      fee: 100,
      seqNum: xdr.Int64.fromString('1'),
      timeBounds: null,
      memo: xdr.Memo.memoNone(),
      operations: [invokeOp],
      ext: new xdr.TransactionV0Ext(0),
    });
    const env = xdr.TransactionEnvelope.envelopeTypeTxV0(
      new xdr.TransactionV0Envelope({ tx: txV0, signatures: [] }),
    );

    const decoded = decodeXdr(env.toXDR('base64'));
    expect(decoded.kind).toBe('TX_V0');
    expect(decoded.sourceAccount).toBe(INNER_SOURCE);
    expect(decoded.operations[0]!.functionName).toBe('burn');
  });

  it('decodes FeeBumpTransaction using INNER tx source account per §5.2 (not fee source)', async () => {
    const authEntry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(TESTNET_XLM_SAC).toScAddress(),
            functionName: 'transfer',
            args: [
              new Address(INNER_SOURCE).toScVal(),
              new Address(RECIPIENT).toScVal(),
              nativeToScVal(10_0000000n, { type: 'i128' }),
            ],
          }),
        ),
        subInvocations: [],
      }),
    });

    const innerXdr = buildInvokeTxV1Xdr(
      INNER_SOURCE,
      TESTNET_XLM_SAC,
      'transfer',
      [
        new Address(INNER_SOURCE).toScVal(),
        new Address(RECIPIENT).toScVal(),
        nativeToScVal(10_0000000n, { type: 'i128' }),
      ],
      [authEntry],
    );

    const innerTx = TransactionBuilder.fromXDR(innerXdr, Networks.TESTNET);
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      FEE_SOURCE,
      '2000',
      innerTx as Parameters<typeof TransactionBuilder.buildFeeBumpTransaction>[2],
      Networks.TESTNET,
    );

    const res = await paneDescribe(feeBump.toXDR(), {
      networkPassphrase: Networks.TESTNET,
    });

    expect(res.envelopeKind).toBe('FEE_BUMP');
    expect(res.sourceAccount).toBe(INNER_SOURCE);
    expect(res.feeSourceAccount).toBe(FEE_SOURCE);
    expect(res.authEntries[0]!.authorizer).toBe(INNER_SOURCE);
    // Auth node describes cleanly because INNER_SOURCE matches `from`, not FEE_SOURCE
    expect(res.authEntries[0]!.root.invocation.mode).toBe('described');
    expect(res.authEntries[0]!.omittable).toBe(true);
  });

  it('decodes SEP-43 HashIDPreimage (legacy ENVELOPE_TYPE_SOROBAN_AUTHORIZATION) and forces raw fallback per §5.2', async () => {
    const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: Buffer.alloc(32, 7),
        nonce: xdr.Int64.fromString('42'),
        signatureExpirationLedger: 1_000_000,
        invocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({
              contractAddress: Address.fromString(TESTNET_XLM_SAC).toScAddress(),
              functionName: 'transfer',
              args: [
                new Address(INNER_SOURCE).toScVal(),
                new Address(RECIPIENT).toScVal(),
                nativeToScVal(10_0000000n, { type: 'i128' }),
              ],
            }),
          ),
          subInvocations: [],
        }),
      }),
    );

    const res = await paneDescribe(preimage.toXDR('base64'), {
      networkPassphrase: Networks.TESTNET,
      currentLedger: 100_000,
    });

    expect(res.envelopeKind).toBe('HASH_ID_PREIMAGE_SOROBAN_AUTH');
    expect(res.authEntries).toHaveLength(1);
    expect(res.authEntries[0]!.root.invocation.mode).toBe('raw_fallback');
    expect(res.riskFlags.some((f) => f.code === 'LEGACY_AUTH_CREDENTIALS')).toBe(true);
    expect(res.riskFlags.some((f) => f.code === 'DISTANT_EXPIRY')).toBe(true);
  });
});

describeSuite('§5.3 Built-in Stellar Asset Contract (SAC) rules (no Wasm hash required)', () => {
  it('renders SAC transfer, approve, burn, and trust (CAP-73) cleanly', async () => {
    // 1. transfer (XLM native)
    const transferXdr = buildInvokeTxV1Xdr(INNER_SOURCE, TESTNET_XLM_SAC, 'transfer', [
      new Address(INNER_SOURCE).toScVal(),
      new Address(RECIPIENT).toScVal(),
      nativeToScVal(25_5000000n, { type: 'i128' }),
    ]);
    const tRes = await paneDescribe(transferXdr, { networkPassphrase: Networks.TESTNET });
    expect(tRes.invocations[0]!.mode).toBe('described');
    expect(tRes.invocations[0]!.isSacBuiltIn).toBe(true);
    expect(tRes.invocations[0]!.intent).toBe('Send tokens');
    expect(tRes.invocations[0]!.fields[0]!.formattedValue).toBe('25.5 XLM');
    expect(tRes.invocations[0]!.rawArgs).toHaveLength(3);

    // 2. approve (USDC issued asset -> MUST display issuer per §5.3)
    const approveXdr = buildInvokeTxV1Xdr(INNER_SOURCE, TESTNET_USDC_SAC, 'approve', [
      new Address(INNER_SOURCE).toScVal(),
      new Address(SPENDER).toScVal(),
      nativeToScVal(100_0000000n, { type: 'i128' }),
      xdr.ScVal.scvU32(500_000),
    ]);
    const aRes = await paneDescribe(approveXdr, { networkPassphrase: Networks.TESTNET });
    expect(aRes.invocations[0]!.mode).toBe('described');
    expect(aRes.invocations[0]!.intent).toBe('Approve token spending');
    expect(aRes.invocations[0]!.fields[1]!.formattedValue).toBe(
      `100 USDC (${TESTNET_USDC_ISSUER})`,
    );

    // 3. burn
    const burnXdr = buildInvokeTxV1Xdr(INNER_SOURCE, TESTNET_XLM_SAC, 'burn', [
      new Address(INNER_SOURCE).toScVal(),
      nativeToScVal(1_0000000n, { type: 'i128' }),
    ]);
    const bRes = await paneDescribe(burnXdr, { networkPassphrase: Networks.TESTNET });
    expect(bRes.invocations[0]!.mode).toBe('described');
    expect(bRes.invocations[0]!.intent).toBe('Burn tokens');
    expect(bRes.invocations[0]!.fields[0]!.formattedValue).toBe('1 XLM');

    // 4. trust (CAP-73) -> MUST show asset code + issuer via sacAssetDisplay
    const trustXdr = buildInvokeTxV1Xdr(INNER_SOURCE, TESTNET_USDC_SAC, 'trust', [
      new Address(INNER_SOURCE).toScVal(),
    ]);
    const trRes = await paneDescribe(trustXdr, { networkPassphrase: Networks.TESTNET });
    expect(trRes.invocations[0]!.mode).toBe('described');
    expect(trRes.invocations[0]!.intent).toBe('Add trustline');
    expect(trRes.invocations[0]!.sacAssetDisplay).toBe(`USDC (${TESTNET_USDC_ISSUER})`);
  });

  it('falls back to raw for non-built-in SAC functions like mint', async () => {
    const mintXdr = buildInvokeTxV1Xdr(INNER_SOURCE, TESTNET_USDC_SAC, 'mint', [
      new Address(RECIPIENT).toScVal(),
      nativeToScVal(10_0000000n, { type: 'i128' }),
    ]);
    const res = await paneDescribe(mintXdr, { networkPassphrase: Networks.TESTNET });
    expect(res.invocations[0]!.mode).toBe('raw_fallback');
    expect(res.invocations[0]!.rawArgs).toHaveLength(2);
  });

  it('never trusts an unverified contract ID claiming to be a SAC', async () => {
    const randomContract = Contract.prototype; // just checking contract ID via StrKey
    expect(randomContract).toBeDefined();
    const fakeContractId = new Asset('FAKE', Keypair.random().publicKey()).contractId(
      Networks.TESTNET,
    );
    const txXdr = buildInvokeTxV1Xdr(INNER_SOURCE, fakeContractId, 'transfer', [
      new Address(INNER_SOURCE).toScVal(),
      new Address(RECIPIENT).toScVal(),
      nativeToScVal(10_0000000n, { type: 'i128' }),
    ]);
    const res = await paneDescribe(txXdr, { networkPassphrase: Networks.TESTNET });
    expect(res.invocations[0]!.mode).toBe('raw_fallback');
  });
});
