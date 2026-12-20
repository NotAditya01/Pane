import type {
  AttestationProvider,
  AttestationVerificationResult,
  OnChainAttestation,
} from './types.js';

export const DEFAULT_ATTESTATION_CACHE_TTL_MS = 12_000; // 10-15s per brief

interface CacheEntry {
  expiresAt: number;
  result: AttestationVerificationResult;
}

/**
 * Short-lived TTL cache for on-chain attestation lookups so live revocation flips
 * are reflected immediately when `skipCache: true` or after the 10-15s TTL.
 */
export class AttestationCache {
  private readonly store = new Map<string, CacheEntry>();

  get(key: string, now: number = Date.now()): AttestationVerificationResult | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return { ...entry.result, fromCache: true };
  }

  set(
    key: string,
    result: AttestationVerificationResult,
    ttlMs: number = DEFAULT_ATTESTATION_CACHE_TTL_MS,
    now: number = Date.now(),
  ): void {
    this.store.set(key, {
      expiresAt: now + ttlMs,
      result: { ...result, fromCache: false },
    });
  }

  clear(): void {
    this.store.clear();
  }
}

export const defaultAttestationCache = new AttestationCache();

export interface VerifyAttestationOptions {
  wasmHash: string;
  descriptorSha256: string;
  provider: AttestationProvider;
  /** Curators to query on-chain (checked in order; trusted curators prioritized). */
  curators: string[];
  /** Curators whose active matching attestations earn green TRUSTED_ATTESTATION. */
  trustedCurators: string[];
  cache?: AttestationCache;
  cacheTtlMs?: number;
  skipCache?: boolean;
  now?: number;
}

/**
 * Verifies a descriptor against the on-chain `pane-registry` attestation layer:
 * Only allowlisted curators can veto a descriptor, even in single-curator discovery.
 * - `revoked === true` or `is_hash_revoked === true` -> `REVOKED_DESCRIPTOR` (force §6 raw fallback)
 * - `descriptor_sha256` mismatch -> `DESCRIPTOR_HASH_MISMATCH` (force §6 raw fallback)
 * - Active + hash match + curator in `trustedCurators` -> `TRUSTED_ATTESTATION`
 * - Active + hash match + curator NOT in allowlist -> `ATTESTED_UNTRUSTED_CURATOR`
 * - Not found -> `UNATTESTED_DESCRIPTOR` (renderable)
 */
export async function verifyAttestation(
  opts: VerifyAttestationOptions,
): Promise<AttestationVerificationResult> {
  const {
    wasmHash,
    descriptorSha256,
    provider,
    curators,
    trustedCurators,
    cache = defaultAttestationCache,
    cacheTtlMs = DEFAULT_ATTESTATION_CACHE_TTL_MS,
    skipCache = false,
    now = Date.now(),
  } = opts;

  const expectedHex = descriptorSha256.toLowerCase();
  const trustedSet = new Set(trustedCurators);
  const cacheKey = `${wasmHash.toLowerCase()}:${expectedHex}:${curators.join(',')}:${trustedCurators.join(',')}`;

  if (!skipCache) {
    const cached = cache.get(cacheKey, now);
    if (cached) return cached;
  }

  // Evaluate trusted curators first, then any other queried curators.
  const orderedCurators = [
    ...curators.filter((c) => trustedSet.has(c)),
    ...curators.filter((c) => !trustedSet.has(c)),
  ];

  let untrustedMatch: { curator: string; attestation: OnChainAttestation } | null = null;
  let hashMismatch: { curator: string; attestation: OnChainAttestation } | null = null;

  for (const curator of orderedCurators) {
    const [attestation, hashRevoked] = await Promise.all([
      provider.getAttestation(wasmHash, curator),
      provider.isHashRevoked(curator, expectedHex),
    ]);

    // Permanent revoked-hash blocklist check (M1 RevokedHashKey)
    if (hashRevoked || attestation?.revoked === true) {
      if (!trustedSet.has(curator)) continue;
      const result: AttestationVerificationResult = {
        state: 'REVOKED_DESCRIPTOR',
        forceRawFallback: true,
        curator,
        attestation: attestation ?? undefined,
        expectedSha256: expectedHex,
        actualSha256: attestation?.descriptorSha256.toLowerCase(),
        fromCache: false,
        reason: hashRevoked
          ? `Descriptor hash ${expectedHex} is permanently revoked by curator ${curator}.`
          : `Attestation for wasm ${wasmHash} by curator ${curator} has been revoked.`,
      };
      cache.set(cacheKey, result, cacheTtlMs, now);
      return result;
    }

    if (!attestation) {
      continue;
    }

    const actualHex = attestation.descriptorSha256.toLowerCase();
    if (actualHex !== expectedHex) {
      if (trustedSet.has(curator) && !hashMismatch) {
        hashMismatch = { curator, attestation };
      }
      continue;
    }

    // Active + hash match
    if (trustedSet.has(curator)) {
      const result: AttestationVerificationResult = {
        state: 'TRUSTED_ATTESTATION',
        forceRawFallback: false,
        curator,
        attestation,
        expectedSha256: expectedHex,
        actualSha256: actualHex,
        fromCache: false,
      };
      cache.set(cacheKey, result, cacheTtlMs, now);
      return result;
    }

    if (!untrustedMatch) {
      untrustedMatch = { curator, attestation };
    }
  }

  if (hashMismatch) {
    const result: AttestationVerificationResult = {
      state: 'DESCRIPTOR_HASH_MISMATCH',
      forceRawFallback: true,
      curator: hashMismatch.curator,
      attestation: hashMismatch.attestation,
      expectedSha256: expectedHex,
      actualSha256: hashMismatch.attestation.descriptorSha256.toLowerCase(),
      fromCache: false,
      reason: `On-chain descriptor_sha256 (${hashMismatch.attestation.descriptorSha256}) does not match descriptor bytes (${expectedHex}).`,
    };
    cache.set(cacheKey, result, cacheTtlMs, now);
    return result;
  }

  if (untrustedMatch) {
    const result: AttestationVerificationResult = {
      state: 'ATTESTED_UNTRUSTED_CURATOR',
      forceRawFallback: false,
      curator: untrustedMatch.curator,
      attestation: untrustedMatch.attestation,
      expectedSha256: expectedHex,
      actualSha256: untrustedMatch.attestation.descriptorSha256.toLowerCase(),
      fromCache: false,
      reason: `Attested by ${untrustedMatch.curator}, who is not in the trusted curator allowlist.`,
    };
    cache.set(cacheKey, result, cacheTtlMs, now);
    return result;
  }

  const result: AttestationVerificationResult = {
    state: 'UNATTESTED_DESCRIPTOR',
    forceRawFallback: false,
    expectedSha256: expectedHex,
    fromCache: false,
  };
  cache.set(cacheKey, result, cacheTtlMs, now);
  return result;
}
