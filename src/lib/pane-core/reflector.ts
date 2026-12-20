import { Account, Contract, Networks, TransactionBuilder, Keypair, xdr, scValToBigInt, rpc } from '@stellar/stellar-sdk';
import { formatScaledBigInt } from './format.js';
import type { ReflectorUsdEstimate } from './types.js';

export const DEFAULT_REFLECTOR_MAX_AGE_SECONDS = 3600; // 1 hour
export const DEFAULT_REFLECTOR_DECIMALS = 14;

export interface ReflectorPriceData {
  /** Oracle price scaled by `decimals` (typically 14 on Reflector). */
  price: bigint;
  /** Number of decimals in `price` (typically 14 on Reflector). */
  decimals: number;
  /** Unix timestamp (seconds) of the oracle observation. */
  timestamp: number;
}

export interface ReflectorOptions {
  /** Injectable price fetcher for tests or custom RPC integrations. */
  fetchPrice?: (assetSymbol: string) => Promise<ReflectorPriceData | null>;
  /** Soroban RPC URL if querying live Reflector contract directly. */
  rpcUrl?: string;
  /** Reflector oracle contract ID on the target network. */
  contractId?: string;
  /** Network passphrase for Soroban simulation (defaults to Mainnet). */
  networkPassphrase?: string;
  /** Maximum acceptable age of the oracle price in seconds (default 3600s). */
  maxAgeSeconds?: number;
  /** Override current Unix timestamp in seconds (for deterministic tests). */
  nowSeconds?: number;
}

/**
 * Queries a Reflector Soroban contract's `lastprice(Asset::Other(Symbol))` via read-only simulation.
 * Fails gracefully to `null` if RPC/contract is unavailable or returns an unexpected shape.
 */
export async function fetchReflectorPriceViaRpc(
  assetSymbol: string,
  rpcUrl: string,
  contractId: string,
  networkPassphrase: string,
): Promise<ReflectorPriceData | null> {
  try {
    const server = new rpc.Server(rpcUrl, { timeout: 5000 });
    const contract = new Contract(contractId);
    // Reflector SEP-40 Asset::Other(Symbol) is encoded as ScVal vec [Symbol("Other"), Symbol(assetSymbol)]
    const assetArg = xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol('Other'),
      xdr.ScVal.scvSymbol(assetSymbol),
    ]);

    const dummyKey = Keypair.random();
    const dummyAccount = new Account(dummyKey.publicKey(), '0');

    const tx = new TransactionBuilder(dummyAccount, {
      fee: '100',
      networkPassphrase,
    })
      .addOperation(contract.call('lastprice', assetArg))
      .setTimeout(30)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) {
      return null;
    }

    const retval = sim.result.retval;
    if (retval.switch() !== xdr.ScValType.scvMap()) {
      return null;
    }

    let price: bigint | null = null;
    let timestamp: number | null = null;

    for (const entry of retval.map() ?? []) {
      if (entry.key().switch() !== xdr.ScValType.scvSymbol()) continue;
      const key = entry.key().sym().toString('utf8');
      if (key === 'price') {
        price = scValToBigInt(entry.val());
      } else if (key === 'timestamp') {
        timestamp = Number(entry.val().u64().toBigInt());
      }
    }

    if (price === null || timestamp === null) return null;
    return { price, decimals: DEFAULT_REFLECTOR_DECIMALS, timestamp };
  } catch {
    return null;
  }
}

/**
 * Read-only Reflector USD helper (ecosystem bonus tool #2).
 * Computes approximate USD value using BigInt-only math (no JS Number precision loss),
 * rounded to 2 decimal places for display (e.g. "123.45"), or returns `null` if unavailable/stale.
 */
export async function getReflectorUsdEstimate(
  assetSymbol: string,
  amountBigInt: bigint,
  decimals: number,
  opts?: ReflectorOptions,
): Promise<ReflectorUsdEstimate | null> {
  if (!assetSymbol || !Number.isInteger(decimals) || decimals < 0 || decimals > 38) {
    return null;
  }

  const maxAgeSeconds = opts?.maxAgeSeconds ?? DEFAULT_REFLECTOR_MAX_AGE_SECONDS;
  const nowSeconds = opts?.nowSeconds ?? Math.floor(Date.now() / 1000);

  let priceData: ReflectorPriceData | null = null;
  try {
    if (opts?.fetchPrice) {
      priceData = await opts.fetchPrice(assetSymbol);
    } else if (opts?.rpcUrl && opts?.contractId) {
      priceData = await fetchReflectorPriceViaRpc(
        assetSymbol,
        opts.rpcUrl,
        opts.contractId,
        opts.networkPassphrase ?? Networks.PUBLIC,
      );
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (!priceData) return null;
  if (priceData.price < 0n || !Number.isInteger(priceData.decimals) || priceData.decimals < 0) {
    return null;
  }
  // Reject stale or future-skewed timestamps
  if (priceData.timestamp > nowSeconds || nowSeconds - priceData.timestamp > maxAgeSeconds) {
    return null;
  }

  // Exact BigInt computation:
  // usdCents = (amountBigInt * priceData.price * 100n) / 10^(decimals + priceData.decimals)
  const totalScaleExp = decimals + priceData.decimals;
  const divisor = 10n ** BigInt(totalScaleExp);
  const scaledCents = (amountBigInt * priceData.price * 100n) / divisor;
  const usdEstimate = formatScaledBigInt(scaledCents, 2, {
    groupThousands: false,
    trimTrailingZeros: false,
  });

  return {
    usdEstimate,
    source: 'reflector',
    timestamp: priceData.timestamp,
  };
}
