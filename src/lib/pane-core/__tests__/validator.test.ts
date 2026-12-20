import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateDescriptor } from '../validator.js';
import type { Sep48Spec } from '../types.js';

const VALID_HASH =
  '131db85e62b0f7e3683bf4b5a6ae22b801d9acb2effd5cf3d78e9921b77b7c94';

const AQUARIUS_FRONT_SPEC: Sep48Spec = {
  functions: [
    {
      name: 'swap_chained',
      inputs: [
        { name: 'user', type: { kind: 'address' } },
        {
          name: 'swaps_chain',
          type: {
            kind: 'vec',
            elementType: {
              kind: 'tuple',
              valueTypes: [
                { kind: 'vec', elementType: { kind: 'address' } },
                { kind: 'bytes_n', n: 32 },
                { kind: 'address' },
              ],
            },
          },
        },
        { name: 'token_in', type: { kind: 'address' } },
        { name: 'in_amount', type: { kind: 'u128' } },
        { name: 'out_min', type: { kind: 'u128' } },
        { name: 'fee_fraction', type: { kind: 'u32' } },
      ],
    },
  ],
};

describe('3-layer descriptor validator', () => {
  describe('Layer 1: duplicate keys & canonical printable ASCII', () => {
    it('rejects duplicate JSON object keys at top-level or nested depth', () => {
      const dupTop = `{
        "version": 1,
        "version": 1,
        "wasm_hashes": ["${VALID_HASH}"],
        "functions": {}
      }`;
      const resTop = validateDescriptor(dupTop);
      expect(resTop.valid).toBe(false);
      expect(resTop.issues.some((i) => i.layer === 1 && i.code === 'DUPLICATE_JSON_KEY')).toBe(true);

      const dupNested = `{
        "version": 1,
        "wasm_hashes": ["${VALID_HASH}"],
        "functions": {
          "transfer": {
            "intent": "Send tokens",
            "intent": "Steal tokens"
          }
        }
      }`;
      const resNested = validateDescriptor(dupNested);
      expect(resNested.valid).toBe(false);
      expect(resNested.issues.some((i) => i.layer === 1 && i.code === 'DUPLICATE_JSON_KEY')).toBe(true);
    });

    it('rejects non-ASCII characters (raw Cyrillic or \\uXXXX escape)', () => {
      // Cyrillic 'С' (U+0421) homoglyph in intent
      const withCyrillic = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          transfer: { intent: 'Send USD\u0421' },
        },
      });
      const res1 = validateDescriptor(withCyrillic);
      expect(res1.valid).toBe(false);
      expect(res1.issues[0]?.layer).toBe(1);

      // Escaped non-ASCII \u00e9
      const withEscape = `{"version":1,"wasm_hashes":["${VALID_HASH}"],"functions":{"transfer":{"intent":"Send caf\\u00e9"}}}`;
      const res2 = validateDescriptor(withEscape);
      expect(res2.valid).toBe(false);
      expect(res2.issues.some((i) => i.layer === 1 && i.code === 'NON_ASCII_STRING')).toBe(true);
    });
  });

  describe('Layer 2: Appendix A draft 2020-12 JSON Schema', () => {
    it('accepts valid descriptor with unknown top-level extension key (§1)', () => {
      const raw = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          transfer: {
            intent: 'Send tokens',
            auth: ['from'],
            fields: [
              { path: ['amount'], label: 'Amount', format: 'amount', token: { self: true } },
            ],
          },
        },
        x_custom_ext: { note: 'ignored per section 1' },
      });
      const res = validateDescriptor(raw);
      expect(res.valid).toBe(true);
      expect(res.descriptorSha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it('rejects unknown keys inside function or field descriptors', () => {
      const raw = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          transfer: {
            intent: 'Send tokens',
            extra_key: true,
          },
        },
      });
      const res = validateDescriptor(raw);
      expect(res.valid).toBe(false);
      expect(res.issues.some((i) => i.layer === 2)).toBe(true);
    });

    it('enforces conditional format properties (amount requires token, percent requires decimals, etc.)', () => {
      const missingToken = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          f: {
            intent: 'Do thing',
            fields: [{ path: ['a'], label: 'Amount', format: 'amount' }],
          },
        },
      });
      expect(validateDescriptor(missingToken).valid).toBe(false);

      const strayDecimals = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          f: {
            intent: 'Do thing',
            fields: [{ path: ['a'], label: 'Raw', decimals: 4 }],
          },
        },
      });
      expect(validateDescriptor(strayDecimals).valid).toBe(false);

      const badEnumKey = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          f: {
            intent: 'Do thing',
            fields: [{ path: ['a'], label: 'Action', format: 'enum', values: { '05': 'Bad' } }],
          },
        },
      });
      expect(validateDescriptor(badEnumKey).valid).toBe(false);
    });
  });

  describe('Layer 3: SEP-48 contractspecv0 semantic validation', () => {
    const richSpec: Sep48Spec = {
      functions: [
        {
          name: 'complex_op',
          inputs: [
            { name: 'user', type: { kind: 'address' } },
            { name: 'amount', type: { kind: 'i128' } },
            { name: 'meta_map', type: { kind: 'map', keyType: { kind: 'symbol' }, valueType: { kind: 'u32' } } },
            { name: 'maybe_id', type: { kind: 'option', valueType: { kind: 'u64' } } },
            { name: 'pair', type: { kind: 'udt', name: 'PairTuple' } },
            { name: 'cfg', type: { kind: 'udt', name: 'Config' } },
            { name: 'flag', type: { kind: 'bool' } },
          ],
        },
      ],
      structs: {
        PairTuple: {
          name: 'PairTuple',
          fields: [
            { name: '0', type: { kind: 'address' } },
            { name: '1', type: { kind: 'u64' } },
          ],
        },
        Config: {
          name: 'Config',
          fields: [
            { name: 'token', type: { kind: 'address' } },
            { name: 'expiry', type: { kind: 'timepoint' } },
          ],
        },
      },
    };

    it('accepts valid tuple struct integer indexing and regular struct member paths', () => {
      const raw = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          complex_op: {
            intent: 'Run complex op',
            auth: ['user'],
            fields: [
              { path: ['amount'], label: 'Amount', format: 'amount', token: { path: ['cfg', 'token'] } },
              { path: ['pair', 0], label: 'First addr' },
              { path: ['pair', -1], label: 'Duration', format: 'duration' },
              { path: ['cfg', 'expiry'], label: 'Expires', format: 'timestamp' },
              { path: ['flag'], label: 'Mode', format: 'bool', true: 'On', false: 'Off' },
            ],
          },
        },
      });
      const res = validateDescriptor(raw, richSpec);
      expect(res.valid).toBe(true);
      expect(res.functionValidity.complex_op).toBe(true);
    });

    it('rejects unknown function and unknown input', () => {
      const unknownFn = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: { ghost_fn: { intent: 'Ghost' } },
      });
      const res1 = validateDescriptor(unknownFn, richSpec);
      expect(res1.valid).toBe(false);
      expect(res1.issues.some((i) => i.code === 'UNKNOWN_FUNCTION')).toBe(true);

      const unknownInput = JSON.stringify({
        version: 1,
        wasm_hashes: [VALID_HASH],
        functions: {
          complex_op: {
            intent: 'Run',
            fields: [{ path: ['nonexistent'], label: 'Nope' }],
          },
        },
      });
      const res2 = validateDescriptor(unknownInput, richSpec);
      expect(res2.valid).toBe(false);
      expect(res2.issues.some((i) => i.code === 'UNKNOWN_INPUT')).toBe(true);
    });

    it('rejects stepping into map or option, string-indexing tuple struct, duplicate field paths, bad format-to-type, and non-address auth/token.path', () => {
      const badCases = [
        {
          desc: 'step into map',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                fields: [{ path: ['meta_map', 'k'], label: 'Map key' }],
              },
            },
          },
          expectedCode: 'STEP_INTO_UNSUPPORTED_TYPE',
        },
        {
          desc: 'step into option',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                fields: [{ path: ['maybe_id', 0], label: 'Opt' }],
              },
            },
          },
          expectedCode: 'STEP_INTO_UNSUPPORTED_TYPE',
        },
        {
          desc: 'string step on tuple struct',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                fields: [{ path: ['pair', '0'], label: 'Tuple string' }],
              },
            },
          },
          expectedCode: 'STRING_STEP_ON_TUPLE_STRUCT',
        },
        {
          desc: 'duplicate field path',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                fields: [
                  { path: ['user'], label: 'User A' },
                  { path: ['user'], label: 'User B' },
                ],
              },
            },
          },
          expectedCode: 'DUPLICATE_FIELD_PATH',
        },
        {
          desc: 'bad format-to-type (amount on address)',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                fields: [
                  { path: ['user'], label: 'Wrong', format: 'amount', token: { self: true } },
                ],
              },
            },
          },
          expectedCode: 'FORMAT_TYPE_MISMATCH',
        },
        {
          desc: 'non-address auth path',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                auth: ['amount'],
              },
            },
          },
          expectedCode: 'AUTH_PATH_NOT_ADDRESS',
        },
        {
          desc: 'non-address token.path',
          doc: {
            version: 1,
            wasm_hashes: [VALID_HASH],
            functions: {
              complex_op: {
                intent: 'Bad',
                fields: [
                  { path: ['amount'], label: 'Amt', format: 'amount', token: { path: ['flag'] } },
                ],
              },
            },
          },
          expectedCode: 'TOKEN_PATH_NOT_ADDRESS',
        },
      ];

      for (const tc of badCases) {
        const res = validateDescriptor(JSON.stringify(tc.doc), richSpec);
        expect(res.valid, tc.desc).toBe(false);
        expect(
          res.issues.some((i) => i.layer === 3 && i.code === tc.expectedCode),
          `${tc.desc} expected ${tc.expectedCode}, got ${JSON.stringify(res.issues)}`,
        ).toBe(true);
      }
    });
  });

  describe('Registry descriptors (registry/descriptors/*.json)', () => {
    const dir = resolve(process.cwd(), 'registry', 'descriptors');
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

    it('has pre-seeded canonical ASCII descriptor files', () => {
      expect(files.length).toBeGreaterThanOrEqual(4);
    });

    it('every descriptor in registry/descriptors/*.json passes Layer 1 + Layer 2 validation', () => {
      for (const file of files) {
        const raw = readFileSync(join(dir, file), 'utf8');
        const res = validateDescriptor(raw);
        expect(res.valid, `${file}: ${JSON.stringify(res.issues)}`).toBe(true);
      }
    });

    it('aquarius-amm-front.json passes full Layer 3 validation against Aquarius SEP-48 spec', () => {
      const raw = readFileSync(join(dir, 'aquarius-amm-front.json'), 'utf8');
      const res = validateDescriptor(raw, AQUARIUS_FRONT_SPEC);
      expect(res.valid).toBe(true);
      expect(res.functionValidity.swap_chained).toBe(true);
    });
  });
});
