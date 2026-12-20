import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  formatBool,
  formatDuration,
  formatEnum,
  formatPercent,
  formatTimestamp,
  sha256Utf8Hex,
} from '../format.js';
import { getReflectorUsdEstimate } from '../reflector.js';

const I128_MAX = (1n << 127n) - 1n; // 170141183460469231731687303715884105727

describe('BigInt-only formatters & SHA-256 helper', () => {
  it('formats i128::MAX with 7 and 18 decimals without any JS Number precision loss', () => {
    const res7 = formatAmount(I128_MAX, {
      contractId: 'CTEST',
      symbol: 'USDC',
      decimals: 7,
      source: 'curated',
    });
    expect(res7.unscaled).toBe(false);
    expect(res7.formatted).toBe('17014118346046923173168730371588.4105727 USDC');

    const res18 = formatAmount(I128_MAX, {
      contractId: 'CTEST18',
      symbol: 'WETH',
      decimals: 18,
      source: 'curated',
    });
    expect(res18.formatted).toBe('170141183460469231731.687303715884105727 WETH');
  });

  it('formats negative amounts, trailing zero trimming, and SAC issuer display (§5.3)', () => {
    const neg = formatAmount(-1000000000n, {
      contractId: 'C1',
      symbol: 'XLM',
      decimals: 7,
      source: 'sac',
      isNative: true,
    });
    expect(neg.formatted).toBe('-100 XLM');

    const issuedSac = formatAmount(27796236n, {
      contractId: 'CXRF',
      symbol: 'XRF',
      decimals: 7,
      source: 'sac',
      isNative: false,
      issuer: 'GCHI6I3X62ND5XUMWINNNKXS2HPYZWKFQBZZYBSMHJ4MIP2XJXSZTXRF',
    });
    expect(issuedSac.formatted).toBe(
      '2.7796236 XRF (GCHI6I3X62ND5XUMWINNNKXS2HPYZWKFQBZZYBSMHJ4MIP2XJXSZTXRF)',
    );
  });

  it('degrades gracefully to raw units when decimals are unresolved (§3.1)', () => {
    const raw = formatAmount(1000000000n, null);
    expect(raw.unscaled).toBe(true);
    expect(raw.formatted).toBe('1000000000 (raw units)');
  });

  it('formats percent using BigInt-only math (§3.4)', () => {
    expect(formatPercent(30n, 4)).toBe('0.3%');
    expect(formatPercent(1250000n, 7)).toBe('12.5%');
    expect(formatPercent(0n, 4)).toBe('0%');
    expect(formatPercent(-5n, 2)).toBe('-5%');
    expect(formatPercent(123456789012345678901n, 18)).toBe('12345.6789012345678901%');
  });

  it('formats timestamp, duration, bool, and enum per §3.2–§3.6', () => {
    expect(formatTimestamp(1795442400n)).toBe('2026-11-23T14:00:00Z');
    expect(formatTimestamp(253402300800n)).toBeNull(); // > 9999-12-31T23:59:59Z

    expect(formatDuration(0n)).toBe('0s');
    expect(formatDuration(2592000n)).toBe('30d');
    expect(formatDuration(5400n)).toBe('1h 30m');
    expect(formatDuration(3601n)).toBe('1h 1s');
    expect(formatDuration(90061n)).toBe('1d 1h 1m 1s');

    expect(formatBool(true, 'Enabled', 'Disabled')).toBe('Enabled');
    expect(formatBool(false, 'Enabled', 'Disabled')).toBe('Disabled');

    expect(formatEnum(2n, { '2': 'Supply collateral', '4': 'Borrow' })).toBe('Supply collateral');
    expect(formatEnum(99n, { '2': 'Supply collateral' })).toBeNull();
  });

  it('computes exact UTF-8 SHA-256 hex digest (§4.3)', () => {
    expect(sha256Utf8Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});

describe('Reflector USD oracle helper', () => {
  it('computes USD estimate using BigInt-only math on valid fresh price', async () => {
    // 100 XLM (7 decimals = 100_0000000) @ $0.25 (14 decimals = 25000000000000n) => $25.00
    const res = await getReflectorUsdEstimate('XLM', 100_0000000n, 7, {
      nowSeconds: 1_700_000_100,
      maxAgeSeconds: 300,
      fetchPrice: async (sym) => {
        expect(sym).toBe('XLM');
        return {
          price: 25_000_000_000_000n,
          decimals: 14,
          timestamp: 1_700_000_000,
        };
      },
    });
    expect(res).toEqual({
      usdEstimate: '25.00',
      source: 'reflector',
      timestamp: 1_700_000_000,
    });
  });

  it('returns null on stale price or fetcher error', async () => {
    const stale = await getReflectorUsdEstimate('XLM', 10_0000000n, 7, {
      nowSeconds: 1_700_010_000,
      maxAgeSeconds: 300,
      fetchPrice: async () => ({
        price: 25_000_000_000_000n,
        decimals: 14,
        timestamp: 1_700_000_000,
      }),
    });
    expect(stale).toBeNull();

    const errored = await getReflectorUsdEstimate('XLM', 10_0000000n, 7, {
      fetchPrice: async () => {
        throw new Error('RPC timeout');
      },
    });
    expect(errored).toBeNull();
  });
});
