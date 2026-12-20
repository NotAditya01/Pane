export const PANE_TESTNET_REGISTRY_ID =
  process.env.NEXT_PUBLIC_PANE_REGISTRY_CONTRACT_ID ||
  'CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H';

export const TRUSTLESS_WORK_TESTNET_ESCROW_ID =
  'CDHAZ2RTE2MDHYQQ7NATF5IVKIFVGLX6FHJ66OPK6MUXBSTRRXFXJ6QB';

export function stellarExpertContractUrl(
  contractId: string,
  network: 'testnet' | 'mainnet' = 'testnet',
): string {
  const segment = network === 'mainnet' ? 'public' : 'testnet';
  return `https://stellar.expert/explorer/${segment}/contract/${contractId}`;
}

export function shortContractId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 6)}…${id.slice(-4)}`;
}

export function shortWasmHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

export type ProvenanceTone = 'good' | 'warn' | 'neutral';

export interface ProvenanceBadgeMeta {
  label: string;
  description: string;
  tone: ProvenanceTone;
}

export function formatProvenanceStatus(status: string): ProvenanceBadgeMeta {
  if (status === 'verified_testnet_live_lookup') {
    return {
      label: 'Verified Testnet lookup',
      description: 'Wasm hash resolved directly from live Stellar Testnet RPC ContractCodeEntry.',
      tone: 'good',
    };
  }
  if (status === 'local_build_m1_release_wasm') {
    return {
      label: 'Local M1 build',
      description: 'Wasm hash computed from local M1 release bytes and deployed to Stellar Testnet.',
      tone: 'neutral',
    };
  }
  if (status === 'placeholder_pending_live_lookup') {
    return {
      label: 'Placeholder · lookup pending',
      description: 'Placeholder Wasm hash awaiting live Soroban RPC verification.',
      tone: 'warn',
    };
  }
  if (status.startsWith('spec_reference')) {
    return {
      label: 'Draft reference',
      description:
        'Reference Wasm hash from the Contract Display Descriptors draft (SEP: To Be Assigned).',
      tone: 'neutral',
    };
  }
  const readable = status
    .trim()
    .replaceAll('_', ' ')
    .replace(/^\w/, (ch) => ch.toUpperCase());
  return {
    label: readable || 'Unverified provenance',
    description: 'Hash provenance recorded in the descriptor metadata.',
    tone: 'neutral',
  };
}

/**
 * Plain-English badge copy for the /registry directory and detail view.
 */
export function formatPlainProvenanceStatus(status: string): ProvenanceBadgeMeta {
  if (status === 'verified_testnet_live_lookup') {
    return {
      label: 'Verified on Testnet',
      description: 'Matches the live contract code currently deployed on Stellar Testnet.',
      tone: 'good',
    };
  }
  if (status === 'local_build_m1_release_wasm') {
    return {
      label: 'Testnet build',
      description: 'Computed from the Pane release build deployed on Stellar Testnet.',
      tone: 'neutral',
    };
  }
  if (status === 'placeholder_pending_live_lookup') {
    return {
      label: 'Pending verification',
      description: 'Waiting for live code hash verification from Stellar RPC.',
      tone: 'warn',
    };
  }
  if (status.startsWith('spec_reference')) {
    return {
      label: 'Reference build',
      description: 'Reference code hash from the Contract Display Descriptors draft.',
      tone: 'neutral',
    };
  }
  return formatProvenanceStatus(status);
}

const CONTRACT_SUMMARIES: Record<string, string> = {
  'pane-registry.json':
    'Publishes and revokes plain-English transaction labels for Stellar smart contracts.',
  'trustless-work-escrow.json':
    'Holds milestone escrow deposits and releases funds to recipients on Stellar.',
  'aquarius-amm-front.json':
    'Routes multi-hop token swaps across Aquarius liquidity pools.',
  'aquarius-amm-router.json':
    'Swaps tokens directly through Aquarius liquidity pools.',
};

export function getContractPlainSummary(file: string): string {
  return (
    CONTRACT_SUMMARIES[file] ??
    'Defines plain-English transaction descriptions matched to this contract code.'
  );
}

export function formatRiskFlagPlain(code: string): { title: string; technicalCode: string } {
  if (code === 'INFINITE_ALLOWANCE') {
    return { title: 'Unlimited spending permission', technicalCode: code };
  }
  if (code === 'AUTH_MISMATCH_FREIGHTER_2196') {
    return { title: 'Hidden action mismatch', technicalCode: code };
  }
  const readable = code
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^\w/, (ch) => ch.toUpperCase());
  return { title: readable, technicalCode: code };
}

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
};

function toSuperscript(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUPERSCRIPTS[ch] ?? ch)
    .join('');
}

function groupIntegerDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface ReflectorUsdDisplay {
  isUnlimited: boolean;
  headline: string;
  exactFormatted: string;
  magnitudeLabel?: string;
}

/**
 * Formats a Reflector oracle USD estimate string for safe UI display.
 * Prevents 32-digit `i128::MAX` infinite-allowance dollar strings from overflowing the layout.
 */
export function formatReflectorUsdDisplay(
  usdEstimate: string,
  options?: { isInfiniteAllowance?: boolean; unlimitedLabel?: string; estimateLabel?: string },
): ReflectorUsdDisplay {
  const trimmed = usdEstimate.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [rawInt = '0', frac] = unsigned.split('.');
  const intDigits = rawInt.replace(/^0+(?=\d)/, '');
  const sign = negative ? '-' : '';
  const exactFormatted = `${sign}$${groupIntegerDigits(intDigits)}${frac !== undefined ? `.${frac}` : ''}`;

  const estimateLabel = options?.estimateLabel ?? 'Reflector estimate';
  const unlimitedLabel = options?.unlimitedLabel ?? 'Unlimited';

  const digitCount = intDigits.length;
  const isHuge = digitCount >= 16;

  if (options?.isInfiniteAllowance || isHuge) {
    const exp = digitCount >= 31 ? 30 : Math.max(15, digitCount - 1);
    const magnitudeLabel = `> $10${toSuperscript(exp)}`;
    return {
      isUnlimited: true,
      headline: `${unlimitedLabel} (${magnitudeLabel} · ${estimateLabel})`,
      exactFormatted,
      magnitudeLabel,
    };
  }

  return {
    isUnlimited: false,
    headline: `${exactFormatted} · ${estimateLabel}`,
    exactFormatted,
  };
}
