import { Asset, Networks } from '@stellar/stellar-sdk';
import type {
  FunctionDescriptor,
  Sep48FunctionSpec,
  TokenMetadata,
  TokenMetadataSource,
} from './types.js';

/**
 * §5.3 Built-in function descriptors for Stellar Asset Contracts (no Wasm, no SEP-48 spec).
 */
export const SAC_BUILTIN_FUNCTIONS: Record<string, FunctionDescriptor> = {
  transfer: {
    intent: 'Send tokens',
    auth: ['from'],
    fields: [
      {
        path: ['amount'],
        label: 'Amount',
        format: 'amount',
        token: { self: true },
      },
      { path: ['to'], label: 'Recipient' },
      { path: ['from'], label: 'From' },
    ],
  },
  approve: {
    intent: 'Approve token spending',
    auth: ['from'],
    fields: [
      { path: ['spender'], label: 'Spender' },
      {
        path: ['amount'],
        label: 'Allowance',
        format: 'amount',
        token: { self: true },
      },
      { path: ['live_until_ledger'], label: 'Expires (ledger)' },
      { path: ['from'], label: 'Owner' },
    ],
  },
  burn: {
    intent: 'Burn tokens',
    auth: ['from'],
    fields: [
      {
        path: ['amount'],
        label: 'Amount',
        format: 'amount',
        token: { self: true },
      },
      { path: ['from'], label: 'From' },
    ],
  },
  trust: {
    intent: 'Add trustline',
    auth: ['addr'],
    fields: [{ path: ['addr'], label: 'Account' }],
  },
};

/**
 * §5.3 Positional argument types for built-in SAC functions.
 */
export const SAC_POSITIONAL_SPECS: Record<string, Sep48FunctionSpec> = {
  transfer: {
    name: 'transfer',
    inputs: [
      { name: 'from', type: { kind: 'address' } },
      { name: 'to', type: { kind: 'muxed_address' } },
      { name: 'amount', type: { kind: 'i128' } },
    ],
  },
  approve: {
    name: 'approve',
    inputs: [
      { name: 'from', type: { kind: 'address' } },
      { name: 'spender', type: { kind: 'address' } },
      { name: 'amount', type: { kind: 'i128' } },
      { name: 'live_until_ledger', type: { kind: 'u32' } },
    ],
  },
  burn: {
    name: 'burn',
    inputs: [
      { name: 'from', type: { kind: 'address' } },
      { name: 'amount', type: { kind: 'i128' } },
    ],
  },
  trust: {
    name: 'trust',
    inputs: [{ name: 'addr', type: { kind: 'address' } }],
  },
};

export interface CuratedAssetDefinition {
  code: string;
  issuer?: string;
  isNative?: boolean;
  decimals: number;
  networks: string[];
}

/**
 * Offline curated Stellar assets (XLM, USDC, EURC, XRF) on Mainnet & Testnet.
 * Contract IDs are derived deterministically via `Asset.contractId(networkPassphrase)` (§5.3),
 * never guessed or fabricated.
 */
export const CURATED_SAC_ASSETS: CuratedAssetDefinition[] = [
  {
    code: 'XLM',
    isNative: true,
    decimals: 7,
    networks: [Networks.PUBLIC, Networks.TESTNET],
  },
  {
    code: 'USDC',
    issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
    decimals: 7,
    networks: [Networks.PUBLIC],
  },
  {
    code: 'USDC',
    issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    decimals: 7,
    networks: [Networks.TESTNET],
  },
  {
    code: 'EURC',
    issuer: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
    decimals: 7,
    networks: [Networks.PUBLIC],
  },
  {
    code: 'XRF',
    issuer: 'GCHI6I3X62ND5XUMWINNNKXS2HPYZWKFQBZZYBSMHJ4MIP2XJXSZTXRF',
    decimals: 7,
    networks: [Networks.PUBLIC],
  },
];

/**
 * Computes the deterministic Stellar Asset Contract ID for a classic Stellar Asset on a network (§5.3).
 */
export function computeSacContractId(
  assetDef: { code: string; issuer?: string; isNative?: boolean },
  networkPassphrase: string,
): string {
  const asset = assetDef.isNative
    ? Asset.native()
    : new Asset(assetDef.code, assetDef.issuer!);
  return asset.contractId(networkPassphrase);
}

/**
 * Verifies whether `contractId` is a known/supplied Stellar Asset Contract by hashing the Asset (§5.3).
 * Returns verified SAC TokenMetadata if matched, or null otherwise.
 */
export function resolveVerifiedSacAsset(
  contractId: string,
  networkPassphrase: string = Networks.TESTNET,
  extraAssets?: Array<{ code: string; issuer?: string; isNative?: boolean }>,
): TokenMetadata | null {
  const candidates: Array<{ code: string; issuer?: string; isNative?: boolean }> = [];

  for (const asset of CURATED_SAC_ASSETS) {
    if (asset.networks.includes(networkPassphrase)) {
      candidates.push(asset);
    }
  }
  if (extraAssets) {
    candidates.push(...extraAssets);
  }

  for (const cand of candidates) {
    try {
      const derivedId = computeSacContractId(cand, networkPassphrase);
      if (derivedId === contractId) {
        return {
          contractId,
          symbol: cand.isNative ? 'XLM' : cand.code,
          decimals: 7,
          source: 'sac',
          unverified: false,
          issuer: cand.isNative ? undefined : cand.issuer,
          isNative: Boolean(cand.isNative),
        };
      }
    } catch {
      // Ignore invalid candidate definitions
    }
  }

  return null;
}

export interface TokenResolutionResult {
  metadata: TokenMetadata | null;
  conflict: boolean;
  conflictDetails?: { curatedDecimals: number; liveDecimals: number };
}

/**
 * Resolves token metadata in strict priority order (§3.1 & §5.3):
 *  1. Verified SAC asset (hash-checked offline)
 *  2. Optional live SEP-41 `decimals()` / `symbol()` (marked `unverified: true`)
 * Also detects decimals conflicts if multiple sources disagree (§3.1 check failure).
 */
export async function resolveTokenMetadata(
  contractId: string,
  options?: {
    networkPassphrase?: string;
    extraSacAssets?: Array<{ code: string; issuer?: string; isNative?: boolean }>;
    curatedTokens?: Record<string, { symbol: string; decimals: number }>;
    fetchLiveTokenMetadata?: (contractId: string) => Promise<TokenMetadataSource | null>;
  },
): Promise<TokenResolutionResult> {
  const networkPassphrase = options?.networkPassphrase ?? Networks.TESTNET;

  // 1. Check verified SAC first (§5.3: symbol and issuer MUST NOT come from any other source)
  const sacMeta = resolveVerifiedSacAsset(
    contractId,
    networkPassphrase,
    options?.extraSacAssets,
  );
  if (sacMeta) {
    return { metadata: sacMeta, conflict: false };
  }

  // 2. Check curated non-SAC token table
  const curated = options?.curatedTokens?.[contractId];

  // 3. Optional live fetch (for conflict detection or fallback)
  let live: TokenMetadataSource | null = null;
  if (options?.fetchLiveTokenMetadata) {
    try {
      live = await options.fetchLiveTokenMetadata(contractId);
    } catch {
      live = null;
    }
  }

  if (curated && live && live.decimals !== undefined && curated.decimals !== live.decimals) {
    return {
      metadata: null,
      conflict: true,
      conflictDetails: {
        curatedDecimals: curated.decimals,
        liveDecimals: live.decimals,
      },
    };
  }

  if (curated) {
    return {
      metadata: {
        contractId,
        symbol: curated.symbol,
        decimals: curated.decimals,
        source: 'curated',
        unverified: false,
      },
      conflict: false,
    };
  }

  if (live && live.decimals !== undefined && live.symbol !== undefined) {
    return {
      metadata: {
        contractId,
        symbol: live.symbol,
        decimals: live.decimals,
        source: 'contract',
        unverified: true,
      },
      conflict: false,
    };
  }

  return { metadata: null, conflict: false };
}
