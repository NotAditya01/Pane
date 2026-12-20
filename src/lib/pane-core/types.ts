import type { xdr } from '@stellar/stellar-sdk';

/**
 * Contract Display Descriptors draft (SEP: To Be Assigned, v0.0.1).
 * Note: Never referred to as "official SEP-2026".
 */

export type DescriptorPathSegment = string | number;
export type DescriptorPath = [string, ...DescriptorPathSegment[]];

export type FieldFormat =
  | 'amount'
  | 'timestamp'
  | 'duration'
  | 'percent'
  | 'bool'
  | 'enum';

export type TokenReference =
  | { self: true }
  | { path: DescriptorPath };

export interface FieldDescriptor {
  path: DescriptorPath;
  label: string;
  format?: FieldFormat;
  token?: TokenReference;
  decimals?: number;
  true?: string;
  false?: string;
  values?: Record<string, string>;
}

export interface FunctionDescriptor {
  intent: string;
  auth?: DescriptorPath;
  fields?: FieldDescriptor[];
}

export interface DescriptorDocument {
  version: 1;
  wasm_hashes: string[];
  functions: Record<string, FunctionDescriptor>;
  [unknownTopLevelKey: string]: unknown;
}

// --- SEP-48 Spec IR ---

export type Sep48Type =
  | { kind: 'val' }
  | { kind: 'bool' }
  | { kind: 'void' }
  | { kind: 'error' }
  | { kind: 'u32' }
  | { kind: 'i32' }
  | { kind: 'u64' }
  | { kind: 'i64' }
  | { kind: 'timepoint' }
  | { kind: 'duration' }
  | { kind: 'u128' }
  | { kind: 'i128' }
  | { kind: 'u256' }
  | { kind: 'i256' }
  | { kind: 'bytes' }
  | { kind: 'bytes_n'; n: number }
  | { kind: 'string' }
  | { kind: 'symbol' }
  | { kind: 'address' }
  | { kind: 'muxed_address' }
  | { kind: 'option'; valueType: Sep48Type }
  | { kind: 'result'; okType: Sep48Type; errorType: Sep48Type }
  | { kind: 'vec'; elementType: Sep48Type }
  | { kind: 'map'; keyType: Sep48Type; valueType: Sep48Type }
  | { kind: 'tuple'; valueTypes: Sep48Type[] }
  | { kind: 'udt'; name: string };

export interface Sep48FunctionInput {
  name: string;
  type: Sep48Type;
}

export interface Sep48FunctionSpec {
  name: string;
  inputs: Sep48FunctionInput[];
}

export interface Sep48StructField {
  name: string;
  type: Sep48Type;
}

export interface Sep48StructSpec {
  name: string;
  fields: Sep48StructField[];
}

export interface Sep48Spec {
  functions: Sep48FunctionSpec[];
  structs?: Record<string, Sep48StructSpec>;
}

// --- Validation ---

export interface ValidationIssue {
  layer: 1 | 2 | 3;
  code: string;
  message: string;
  path?: string;
  functionName?: string;
}

export interface ValidationResult {
  valid: boolean;
  document?: DescriptorDocument;
  descriptorSha256?: string;
  issues: ValidationIssue[];
  /** Per-function validity from Layer 3 (per §4.3, one bad function does not invalidate others). */
  functionValidity: Record<string, boolean>;
}

// --- Trust & Attestation ---

export type TrustState =
  | 'TRUSTED_ATTESTATION'
  | 'ATTESTED_UNTRUSTED_CURATOR'
  | 'REVOKED_DESCRIPTOR'
  | 'DESCRIPTOR_HASH_MISMATCH'
  | 'UNATTESTED_DESCRIPTOR';

export interface OnChainAttestation {
  curator: string;
  wasmHash: string;
  descriptorSha256: string;
  uri: string;
  ledger: number;
  revoked: boolean;
}

export interface AttestationVerificationResult {
  state: TrustState;
  forceRawFallback: boolean;
  curator?: string;
  attestation?: OnChainAttestation;
  expectedSha256: string;
  actualSha256?: string;
  fromCache: boolean;
  reason?: string;
}

export interface AttestationProvider {
  getAttestation(wasmHash: string, curator: string): Promise<OnChainAttestation | null>;
  isHashRevoked(curator: string, descriptorSha256: string): Promise<boolean>;
}

// --- Security Risk Flags ---

export type RiskFlagCode =
  | 'INFINITE_ALLOWANCE'
  | 'DISTANT_EXPIRY'
  | 'AUTH_MISMATCH_FREIGHTER_2196'
  | 'LEGACY_AUTH_CREDENTIALS'
  | 'NON_ASCII_TOKEN_SYMBOL'
  | 'TOKEN_METADATA_CONFLICT'
  | 'REVOKED_DESCRIPTOR'
  | 'DESCRIPTOR_HASH_MISMATCH';

export type RiskSeverity = 'HIGH' | 'MEDIUM' | 'INFO';

export interface RiskFlag {
  code: RiskFlagCode;
  severity: RiskSeverity;
  message: string;
  details?: Record<string, unknown>;
}

// --- Token Metadata & Reflector ---

export interface TokenMetadata {
  contractId: string;
  symbol: string;
  decimals: number;
  source: 'sac' | 'curated' | 'contract';
  unverified: boolean;
  /** Non-native SAC assets MUST display issuer alongside code (§5.3). */
  issuer?: string;
  isNative?: boolean;
}

export interface TokenMetadataSource {
  symbol?: string;
  decimals?: number;
  source: 'sac' | 'curated' | 'contract';
  issuer?: string;
  isNative?: boolean;
}

export interface ReflectorUsdEstimate {
  usdEstimate: string;
  source: 'reflector';
  timestamp: number;
}

// --- XDR Decoding ---

export type DecodedEnvelopeKind =
  | 'TX_V0'
  | 'TX_V1'
  | 'FEE_BUMP'
  | 'HASH_ID_PREIMAGE_SOROBAN_AUTH';

export type CredentialsKind =
  | 'SOROBAN_CREDENTIALS_SOURCE_ACCOUNT'
  | 'SOROBAN_CREDENTIALS_ADDRESS'
  | 'SOROBAN_CREDENTIALS_ADDRESS_V2'
  | 'SOROBAN_CREDENTIALS_ADDRESS_WITH_DELEGATES'
  | 'UNKNOWN';

export interface DecodedRawArg {
  index: number;
  name?: string;
  scValType: string;
  rawValue: string;
  scVal: xdr.ScVal;
}

export interface DecodedAuthInvocation {
  functionType: 'CONTRACT_FN' | 'CREATE_CONTRACT' | 'CREATE_CONTRACT_V2';
  contractId?: string;
  functionName?: string;
  args: DecodedRawArg[];
  subInvocations: DecodedAuthInvocation[];
}

export interface DecodedAuthEntry {
  credentialsKind: CredentialsKind;
  isLegacyCredentials: boolean;
  authorizer?: string;
  nonce?: string;
  signatureExpirationLedger?: number;
  rootInvocation: DecodedAuthInvocation;
  /** True when §5.2 allows omitting this entry as redundant with the host function invocation. */
  omittable: boolean;
}

export interface DecodedInvokeOperation {
  operationIndex: number;
  operationSource?: string;
  effectiveSource: string;
  contractId: string;
  functionName: string;
  args: DecodedRawArg[];
  authEntries: DecodedAuthEntry[];
}

export interface DecodedXdrPayload {
  kind: DecodedEnvelopeKind;
  /** For FEE_BUMP, this is the INNER transaction source account (§5.2). */
  sourceAccount?: string;
  /** For FEE_BUMP, the fee source account (kept separate from inner source). */
  feeSourceAccount?: string;
  operations: DecodedInvokeOperation[];
  /** Populated for SEP-43 HashIDPreimage single-entry signing. */
  preimageAuth?: {
    preimageType: string;
    networkIdHex: string;
    nonce: string;
    signatureExpirationLedger: number;
    authorizer?: string;
    isLegacy: boolean;
    invocation: DecodedAuthInvocation;
  };
}

// --- Described Output ---

export interface DescribedField {
  label: string;
  path: DescriptorPath;
  formattedValue: string;
  rawValue: string;
  format?: FieldFormat;
  unscaled?: boolean;
  unverifiedMetadata?: boolean;
  token?: TokenMetadata;
  usdEstimate?: ReflectorUsdEstimate | null;
}

export interface DescribedInvocation {
  mode: 'described' | 'raw_fallback';
  isSacBuiltIn: boolean;
  contractId: string;
  functionName: string;
  intent?: string;
  fields: DescribedField[];
  omittedParameterCount: number;
  /** Mandatory §5.1 & §6 raw view of every argument. */
  rawArgs: DecodedRawArg[];
  fallbackReason?: string;
  /** For SAC `trust` (§5.3), asset code + issuer shown alongside contract ID. */
  sacAssetDisplay?: string;
}

export interface DescribedAuthNode {
  invocation: DescribedInvocation;
  subInvocations: DescribedAuthNode[];
}

export interface DescribedAuthEntry {
  credentialsKind: CredentialsKind;
  isLegacyCredentials: boolean;
  authorizer?: string;
  signatureExpirationLedger?: number;
  omittable: boolean;
  root: DescribedAuthNode;
}

export interface DescribeResult {
  specNotice: 'Contract Display Descriptors draft (SEP: To Be Assigned)';
  envelopeKind: DecodedEnvelopeKind;
  sourceAccount?: string;
  feeSourceAccount?: string;
  invocations: DescribedInvocation[];
  authEntries: DescribedAuthEntry[];
  trust?: AttestationVerificationResult;
  riskFlags: RiskFlag[];
  /** Always present raw decoded payload (§5.1 & §6). */
  raw: DecodedXdrPayload;
}

// --- Describe Options ---

export interface DescribeOptions {
  /** Network passphrase used for SAC asset-to-contract-ID verification (§5.3). */
  networkPassphrase?: string;
  /** Current ledger sequence for DISTANT_EXPIRY calculation. */
  currentLedger?: number;
  /** Ledger distance threshold for DISTANT_EXPIRY (default 518_400 ~ 30 days at 5s/ledger). */
  distantExpiryLedgers?: number;
  /** Map of contractId -> wasmHash (resolved per §4.1). */
  contractWasmHashes?: Record<string, string>;
  /** Raw JSON descriptor documents keyed by wasmHash (or array to search). */
  descriptors?: string[] | Record<string, string>;
  /** SEP-48 specs keyed by wasmHash. */
  sep48Specs?: Record<string, Sep48Spec | xdr.ScSpecEntry[]>;
  /** Additional SAC assets to verify against contract IDs (§5.3). */
  sacAssets?: Array<{ code: string; issuer?: string; isNative?: boolean }>;
  /** Offline curated non-SAC token metadata keyed by contract ID. */
  curatedTokens?: Record<string, { symbol: string; decimals: number }>;
  /** Optional live SEP-41 token metadata fetcher (results marked unverified). */
  fetchLiveTokenMetadata?: (contractId: string) => Promise<TokenMetadataSource | null>;
  /** Optional attestation provider + curator list for on-chain trust verification. */
  attestation?: {
    provider: AttestationProvider;
    curators: string[];
    trustedCurators: string[];
    cache?: import('./attestation.js').AttestationCache;
    cacheTtlMs?: number;
    skipCache?: boolean;
  };
  /** Optional Reflector USD price lookup options. */
  reflector?: {
    enabled?: boolean;
    fetchPrice?: (assetSymbol: string) => Promise<{ price: bigint; decimals: number; timestamp: number } | null>;
    maxAgeSeconds?: number;
    nowSeconds?: number;
  };
}
