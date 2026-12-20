import { createHash } from 'node:crypto';
import type { TokenMetadata } from './types.js';

export const MAX_DECIMALS = 38;
export const MAX_RFC3339_TIMESTAMP = 253402300799n; // 9999-12-31T23:59:59Z
export const MAX_SYMBOL_DISPLAY_LEN = 32;

const PRINTABLE_ASCII_RE = /^[\x20-\x7E]*$/;

/**
 * §4.3: SHA-256 of the exact UTF-8 bytes of the descriptor document as published.
 */
export function sha256Utf8Hex(input: string): string {
  return createHash('sha256').update(Buffer.from(input, 'utf8')).digest('hex');
}

/**
 * Checks whether a string consists solely of printable ASCII (U+0020..U+007E).
 */
export function isPrintableAscii(value: string): boolean {
  return PRINTABLE_ASCII_RE.test(value);
}

/**
 * §3.1: Validate and bound a token symbol.
 * Returns null if the symbol is empty or contains non-printable-ASCII characters (check failure).
 */
export function sanitizeTokenSymbol(symbol: string): string | null {
  if (symbol.length === 0 || !isPrintableAscii(symbol)) {
    return null;
  }
  if (symbol.length > MAX_SYMBOL_DISPLAY_LEN) {
    return `${symbol.slice(0, MAX_SYMBOL_DISPLAY_LEN)}...`;
  }
  return symbol;
}

/**
 * Adds `,` thousands grouping to an unsigned integer digit string.
 */
function groupIntegerDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const parts: string[] = [];
  let i = digits.length;
  while (i > 0) {
    const start = Math.max(0, i - 3);
    parts.unshift(digits.slice(start, i));
    i = start;
  }
  return parts.join(',');
}

/**
 * Core BigInt-only base-10 decimal scaling.
 * Formats `value / 10^decimals` exactly with zero JS Number float math.
 * Trailing fractional zeros are omitted per §3.1 and §3.4.
 */
export function formatScaledBigInt(
  value: bigint,
  decimals: number,
  options?: { groupThousands?: boolean; trimTrailingZeros?: boolean },
): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
    throw new RangeError(`decimals must be an integer between 0 and ${MAX_DECIMALS}`);
  }
  const groupThousands = options?.groupThousands ?? false;
  const trimTrailingZeros = options?.trimTrailingZeros ?? true;

  const negative = value < 0n;
  const abs = negative ? -value : value;
  const sign = negative ? '-' : '';

  if (decimals === 0) {
    const intStr = abs.toString(10);
    return `${sign}${groupThousands ? groupIntegerDigits(intStr) : intStr}`;
  }

  const scale = 10n ** BigInt(decimals);
  const intPart = abs / scale;
  const fracPart = abs % scale;

  const intStr = groupThousands
    ? groupIntegerDigits(intPart.toString(10))
    : intPart.toString(10);

  if (fracPart === 0n && trimTrailingZeros) {
    return `${sign}${intStr}`;
  }

  let fracStr = fracPart.toString(10).padStart(decimals, '0');
  if (trimTrailingZeros) {
    fracStr = fracStr.replace(/0+$/, '');
  }

  if (fracStr.length === 0) {
    return `${sign}${intStr}`;
  }
  return `${sign}${intStr}.${fracStr}`;
}

export interface FormattedAmountResult {
  formatted: string;
  unscaled: boolean;
  /** True when the token symbol violated the printable ASCII rule (§3.1 check failure). */
  symbolInvalid?: boolean;
}

/**
 * §3.1 `amount` formatter using BigInt-only base-10 arithmetic.
 */
export function formatAmount(
  value: bigint,
  token?: Pick<TokenMetadata, 'contractId' | 'symbol' | 'decimals' | 'issuer' | 'isNative' | 'source'> | null,
  options?: { groupThousands?: boolean },
): FormattedAmountResult {
  if (!token || token.decimals === undefined || token.decimals < 0 || token.decimals > MAX_DECIMALS) {
    const rawStr = value.toString(10);
    if (token?.symbol) {
      const safeSymbol = sanitizeTokenSymbol(token.symbol);
      if (safeSymbol === null) {
        return { formatted: `${rawStr} (raw units)`, unscaled: true, symbolInvalid: true };
      }
      return { formatted: `${rawStr} (raw units) ${safeSymbol}`, unscaled: true };
    }
    const suffix = token?.contractId ? ` ${token.contractId}` : '';
    return { formatted: `${rawStr} (raw units)${suffix}`, unscaled: true };
  }

  const scaled = formatScaledBigInt(value, token.decimals, {
    groupThousands: options?.groupThousands ?? false,
    trimTrailingZeros: true,
  });

  if (token.symbol) {
    const safeSymbol = sanitizeTokenSymbol(token.symbol);
    if (safeSymbol === null) {
      return { formatted: `${value.toString(10)} (raw units)`, unscaled: true, symbolInvalid: true };
    }
    // §5.3: For non-native Stellar Asset Contracts, issuer MUST be displayed together with the code.
    if (token.source === 'sac' && !token.isNative && token.issuer) {
      return { formatted: `${scaled} ${safeSymbol} (${token.issuer})`, unscaled: false };
    }
    return { formatted: `${scaled} ${safeSymbol}`, unscaled: false };
  }

  return { formatted: `${scaled} ${token.contractId}`, unscaled: false };
}

/**
 * §3.4 `percent` formatter using BigInt-only arithmetic.
 * Ratio is `value / 10^decimals`; displays `(value * 100) / 10^decimals` followed by `%`.
 */
export function formatPercent(value: bigint, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
    throw new RangeError(`percent decimals must be an integer between 0 and ${MAX_DECIMALS}`);
  }
  if (decimals >= 2) {
    return `${formatScaledBigInt(value, decimals - 2, { trimTrailingZeros: true })}%`;
  }
  const multiplied = value * 10n ** BigInt(2 - decimals);
  return `${multiplied.toString(10)}%`;
}

/**
 * §3.2 `timestamp` formatter.
 * Seconds since Unix epoch -> RFC 3339 UTC string.
 * Returns null if value < 0 or > 253402300799 (9999-12-31T23:59:59Z) — check failure (§4.4).
 */
export function formatTimestamp(seconds: bigint): string | null {
  if (seconds < 0n || seconds > MAX_RFC3339_TIMESTAMP) {
    return null;
  }
  const ms = Number(seconds) * 1000;
  const iso = new Date(ms).toISOString();
  // Remove `.000` milliseconds to match RFC 3339 seconds precision `YYYY-MM-DDTHH:MM:SSZ`
  return iso.replace(/\.000Z$/, 'Z');
}

/**
 * §3.3 `duration` formatter.
 * Renders seconds as days, hours, minutes, seconds; omits zero units; 0 renders as `0s`.
 */
export function formatDuration(seconds: bigint): string {
  if (seconds < 0n) {
    return `-${formatDuration(-seconds)}`;
  }
  if (seconds === 0n) {
    return '0s';
  }
  const days = seconds / 86400n;
  const remDays = seconds % 86400n;
  const hours = remDays / 3600n;
  const remHours = remDays % 3600n;
  const minutes = remHours / 60n;
  const secs = remHours % 60n;

  const parts: string[] = [];
  if (days > 0n) parts.push(`${days.toString(10)}d`);
  if (hours > 0n) parts.push(`${hours.toString(10)}h`);
  if (minutes > 0n) parts.push(`${minutes.toString(10)}m`);
  if (secs > 0n) parts.push(`${secs.toString(10)}s`);
  return parts.join(' ');
}

/**
 * §3.5 `bool` formatter.
 */
export function formatBool(value: boolean, trueLabel: string, falseLabel: string): string {
  return value ? trueLabel : falseLabel;
}

/**
 * §3.6 `enum` formatter.
 * Returns null if value has no entry in `values` (check failure per §4.4).
 */
export function formatEnum(value: bigint, values: Record<string, string>): string | null {
  const key = value.toString(10);
  if (Object.prototype.hasOwnProperty.call(values, key)) {
    return values[key]!;
  }
  return null;
}
