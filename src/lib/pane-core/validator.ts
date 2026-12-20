import Ajv2020Module from 'ajv/dist/2020.js';
import { xdr } from '@stellar/stellar-sdk';
import schema from './schema.json' with { type: 'json' };
import { isPrintableAscii, sha256Utf8Hex } from './format.js';
import type {
  DescriptorDocument,
  DescriptorPath,
  FieldFormat,
  FunctionDescriptor,
  Sep48Spec,
  Sep48StructSpec,
  Sep48Type,
  ValidationIssue,
  ValidationResult,
} from './types.js';

// Handle ESM / CJS interop cleanly for ajv/dist/2020
const Ajv2020 = (
  typeof Ajv2020Module === 'function'
    ? Ajv2020Module
    : (Ajv2020Module as unknown as { default: typeof Ajv2020Module }).default
) as typeof Ajv2020Module;

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateSchemaFn = ajv.compile(schema);

// --- Layer 1: Strict Duplicate-Key JSON Parser + Canonical Printable ASCII Check ---

const CANONICAL_RAW_ASCII_RE = /^[\x09\x0A\x0D\x20-\x7E]*$/;

interface JsonParseResult {
  value?: unknown;
  issues: ValidationIssue[];
}

/**
 * Recursive-descent JSON parser that rejects ANY duplicate object key at any depth (§1),
 * and rejects any string containing characters outside printable ASCII (U+0020..U+007E).
 */
function parseJsonStrict(raw: string): JsonParseResult {
  const issues: ValidationIssue[] = [];

  if (!CANONICAL_RAW_ASCII_RE.test(raw)) {
    issues.push({
      layer: 1,
      code: 'NON_ASCII_DESCRIPTOR',
      message: 'Descriptor JSON MUST contain strictly printable ASCII characters (U+0020..U+007E plus standard JSON whitespace).',
    });
    return { issues };
  }

  let pos = 0;
  const len = raw.length;

  function skipWs(): void {
    while (pos < len) {
      const ch = raw.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        pos++;
      } else {
        break;
      }
    }
  }

  function parseString(jsonPath: string): string {
    if (raw[pos] !== '"') {
      throw new SyntaxError(`Expected '"' at position ${pos}`);
    }
    pos++; // skip opening quote
    let out = '';
    while (pos < len) {
      const ch = raw[pos]!;
      if (ch === '"') {
        pos++;
        if (!isPrintableAscii(out)) {
          issues.push({
            layer: 1,
            code: 'NON_ASCII_STRING',
            message: `String at ${jsonPath} contains non-printable or non-ASCII characters.`,
            path: jsonPath,
          });
        }
        return out;
      }
      if (ch === '\\') {
        pos++;
        if (pos >= len) throw new SyntaxError('Unterminated escape sequence');
        const esc = raw[pos]!;
        pos++;
        switch (esc) {
          case '"':
            out += '"';
            break;
          case '\\':
            out += '\\';
            break;
          case '/':
            out += '/';
            break;
          case 'b':
            out += '\b';
            break;
          case 'f':
            out += '\f';
            break;
          case 'n':
            out += '\n';
            break;
          case 'r':
            out += '\r';
            break;
          case 't':
            out += '\t';
            break;
          case 'u': {
            const hex = raw.slice(pos, pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              throw new SyntaxError(`Invalid \\u escape at position ${pos}`);
            }
            pos += 4;
            const code = parseInt(hex, 16);
            out += String.fromCharCode(code);
            break;
          }
          default:
            throw new SyntaxError(`Invalid escape '\\${esc}' at position ${pos - 1}`);
        }
      } else {
        const code = ch.charCodeAt(0);
        if (code < 0x20) {
          throw new SyntaxError(`Unescaped control character at position ${pos}`);
        }
        out += ch;
        pos++;
      }
    }
    throw new SyntaxError('Unterminated string');
  }

  function parseNumber(): number {
    const start = pos;
    if (raw[pos] === '-') pos++;
    if (pos >= len) throw new SyntaxError('Unexpected end of number');
    if (raw[pos] === '0') {
      pos++;
    } else if (raw[pos]! >= '1' && raw[pos]! <= '9') {
      while (pos < len && raw[pos]! >= '0' && raw[pos]! <= '9') pos++;
    } else {
      throw new SyntaxError(`Invalid number at position ${pos}`);
    }
    if (raw[pos] === '.') {
      pos++;
      if (pos >= len || raw[pos]! < '0' || raw[pos]! > '9') {
        throw new SyntaxError(`Invalid fraction at position ${pos}`);
      }
      while (pos < len && raw[pos]! >= '0' && raw[pos]! <= '9') pos++;
    }
    if (raw[pos] === 'e' || raw[pos] === 'E') {
      pos++;
      if (raw[pos] === '+' || raw[pos] === '-') pos++;
      if (pos >= len || raw[pos]! < '0' || raw[pos]! > '9') {
        throw new SyntaxError(`Invalid exponent at position ${pos}`);
      }
      while (pos < len && raw[pos]! >= '0' && raw[pos]! <= '9') pos++;
    }
    return Number(raw.slice(start, pos));
  }

  function parseObject(jsonPath: string): Record<string, unknown> {
    pos++; // skip '{'
    skipWs();
    const obj: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const seen = new Set<string>();
    if (raw[pos] === '}') {
      pos++;
      return { ...obj };
    }
    while (true) {
      skipWs();
      if (raw[pos] !== '"') {
        throw new SyntaxError(`Expected object key at position ${pos}`);
      }
      const key = parseString(`${jsonPath}.<key>`);
      const childPath = `${jsonPath}.${key}`;
      if (seen.has(key)) {
        issues.push({
          layer: 1,
          code: 'DUPLICATE_JSON_KEY',
          message: `Duplicate JSON object key "${key}" at ${jsonPath} invalidates the entire descriptor (§1).`,
          path: childPath,
        });
      }
      seen.add(key);
      skipWs();
      if (raw[pos] !== ':') {
        throw new SyntaxError(`Expected ':' at position ${pos}`);
      }
      pos++;
      skipWs();
      obj[key] = parseValue(childPath);
      skipWs();
      if (raw[pos] === '}') {
        pos++;
        return { ...obj };
      }
      if (raw[pos] !== ',') {
        throw new SyntaxError(`Expected ',' or '}' at position ${pos}`);
      }
      pos++;
    }
  }

  function parseArray(jsonPath: string): unknown[] {
    pos++; // skip '['
    skipWs();
    const arr: unknown[] = [];
    if (raw[pos] === ']') {
      pos++;
      return arr;
    }
    let idx = 0;
    while (true) {
      skipWs();
      arr.push(parseValue(`${jsonPath}[${idx}]`));
      idx++;
      skipWs();
      if (raw[pos] === ']') {
        pos++;
        return arr;
      }
      if (raw[pos] !== ',') {
        throw new SyntaxError(`Expected ',' or ']' at position ${pos}`);
      }
      pos++;
    }
  }

  function parseValue(jsonPath: string): unknown {
    skipWs();
    if (pos >= len) throw new SyntaxError('Unexpected end of JSON input');
    const ch = raw[pos]!;
    if (ch === '{') return parseObject(jsonPath);
    if (ch === '[') return parseArray(jsonPath);
    if (ch === '"') return parseString(jsonPath);
    if (ch === 't') {
      if (raw.slice(pos, pos + 4) === 'true') {
        pos += 4;
        return true;
      }
      throw new SyntaxError(`Unexpected token at position ${pos}`);
    }
    if (ch === 'f') {
      if (raw.slice(pos, pos + 5) === 'false') {
        pos += 5;
        return false;
      }
      throw new SyntaxError(`Unexpected token at position ${pos}`);
    }
    if (ch === 'n') {
      if (raw.slice(pos, pos + 4) === 'null') {
        pos += 4;
        return null;
      }
      throw new SyntaxError(`Unexpected token at position ${pos}`);
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      return parseNumber();
    }
    throw new SyntaxError(`Unexpected character '${ch}' at position ${pos}`);
  }

  try {
    const value = parseValue('$');
    skipWs();
    if (pos !== len) {
      issues.push({
        layer: 1,
        code: 'INVALID_JSON',
        message: `Unexpected trailing characters at position ${pos}.`,
      });
      return { issues };
    }
    return { value, issues };
  } catch (err) {
    issues.push({
      layer: 1,
      code: 'INVALID_JSON',
      message: err instanceof Error ? err.message : 'Invalid JSON syntax.',
    });
    return { issues };
  }
}

// --- SEP-48 XDR Spec Parser ---

function mapScSpecTypeDef(typeDef: xdr.ScSpecTypeDef): Sep48Type {
  const sw = typeDef.switch();
  const T = xdr.ScSpecType;
  switch (sw) {
    case T.scSpecTypeVal():
      return { kind: 'val' };
    case T.scSpecTypeBool():
      return { kind: 'bool' };
    case T.scSpecTypeVoid():
      return { kind: 'void' };
    case T.scSpecTypeError():
      return { kind: 'error' };
    case T.scSpecTypeU32():
      return { kind: 'u32' };
    case T.scSpecTypeI32():
      return { kind: 'i32' };
    case T.scSpecTypeU64():
      return { kind: 'u64' };
    case T.scSpecTypeI64():
      return { kind: 'i64' };
    case T.scSpecTypeTimepoint():
      return { kind: 'timepoint' };
    case T.scSpecTypeDuration():
      return { kind: 'duration' };
    case T.scSpecTypeU128():
      return { kind: 'u128' };
    case T.scSpecTypeI128():
      return { kind: 'i128' };
    case T.scSpecTypeU256():
      return { kind: 'u256' };
    case T.scSpecTypeI256():
      return { kind: 'i256' };
    case T.scSpecTypeBytes():
      return { kind: 'bytes' };
    case T.scSpecTypeBytesN():
      return { kind: 'bytes_n', n: typeDef.bytesN().n() };
    case T.scSpecTypeString():
      return { kind: 'string' };
    case T.scSpecTypeSymbol():
      return { kind: 'symbol' };
    case T.scSpecTypeAddress():
      return { kind: 'address' };
    case T.scSpecTypeMuxedAddress():
      return { kind: 'muxed_address' };
    case T.scSpecTypeOption():
      return { kind: 'option', valueType: mapScSpecTypeDef(typeDef.option().valueType()) };
    case T.scSpecTypeResult():
      return {
        kind: 'result',
        okType: mapScSpecTypeDef(typeDef.result().okType()),
        errorType: mapScSpecTypeDef(typeDef.result().errorType()),
      };
    case T.scSpecTypeVec():
      return { kind: 'vec', elementType: mapScSpecTypeDef(typeDef.vec().elementType()) };
    case T.scSpecTypeMap():
      return {
        kind: 'map',
        keyType: mapScSpecTypeDef(typeDef.map().keyType()),
        valueType: mapScSpecTypeDef(typeDef.map().valueType()),
      };
    case T.scSpecTypeTuple():
      return {
        kind: 'tuple',
        valueTypes: typeDef.tuple().valueTypes().map(mapScSpecTypeDef),
      };
    case T.scSpecTypeUdt():
      return { kind: 'udt', name: typeDef.udt().name().toString('utf8') };
    default:
      return { kind: 'val' };
  }
}

/**
 * Converts decoded XDR `ScSpecEntry[]` (from a Wasm's `contractspecv0` section) into `Sep48Spec`.
 */
export function parseSep48Entries(entries: xdr.ScSpecEntry[]): Sep48Spec {
  const functions: Sep48Spec['functions'] = [];
  const structs: Record<string, Sep48StructSpec> = {};

  for (const entry of entries) {
    const kind = entry.switch();
    if (kind === xdr.ScSpecEntryKind.scSpecEntryFunctionV0()) {
      const fn = entry.functionV0();
      functions.push({
        name: fn.name().toString('utf8'),
        inputs: fn.inputs().map((inp) => ({
          name: inp.name().toString('utf8'),
          type: mapScSpecTypeDef(inp.type()),
        })),
      });
    } else if (kind === xdr.ScSpecEntryKind.scSpecEntryUdtStructV0()) {
      const st = entry.udtStructV0();
      const name = st.name().toString('utf8');
      structs[name] = {
        name,
        fields: st.fields().map((f) => ({
          name: f.name().toString('utf8'),
          type: mapScSpecTypeDef(f.type()),
        })),
      };
    }
  }

  return { functions, structs };
}

// --- Layer 3: SEP-48 Semantic Checks (§4.3) ---

const FORMAT_ACCEPTED_TYPES: Record<FieldFormat, ReadonlySet<Sep48Type['kind']>> = {
  amount: new Set(['i128', 'u128', 'i64', 'u64', 'i32', 'u32']),
  timestamp: new Set(['u64', 'timepoint']),
  duration: new Set(['u32', 'u64', 'duration']),
  percent: new Set(['i128', 'u128', 'i64', 'u64', 'i32', 'u32']),
  bool: new Set(['bool']),
  enum: new Set(['u32', 'i32', 'u64', 'i64']),
};

/**
 * §2.1: A tuple struct is a struct whose `n` members are named exactly "0" to "n-1", in order.
 */
export function isTupleStruct(structSpec: Sep48StructSpec): boolean {
  if (structSpec.fields.length === 0) return false;
  for (let i = 0; i < structSpec.fields.length; i++) {
    if (structSpec.fields[i]!.name !== String(i)) {
      return false;
    }
  }
  return true;
}

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;

export interface ResolvedPathResult {
  type?: Sep48Type;
  error?: { code: string; message: string };
}

export function resolveSpecPath(
  path: DescriptorPath,
  inputs: Sep48Spec['functions'][number]['inputs'],
  structs: Record<string, Sep48StructSpec>,
): ResolvedPathResult {
  const [first, ...rest] = path;
  const input = inputs.find((i) => i.name === first);
  if (!input) {
    return {
      error: {
        code: 'UNKNOWN_INPUT',
        message: `Path root "${first}" does not match any function input.`,
      },
    };
  }

  let current: Sep48Type = input.type;

  for (let i = 0; i < rest.length; i++) {
    const seg = rest[i]!;

    if (current.kind === 'map' || current.kind === 'option') {
      return {
        error: {
          code: 'STEP_INTO_UNSUPPORTED_TYPE',
          message: `Cannot step into "${current.kind}" at path segment "${String(seg)}" (§2.1).`,
        },
      };
    }

    if (typeof seg === 'number') {
      if (!Number.isInteger(seg) || seg < INT32_MIN || seg > INT32_MAX) {
        return {
          error: {
            code: 'INVALID_PATH_INDEX',
            message: `Path index ${seg} must be a 32-bit signed integer.`,
          },
        };
      }
      if (current.kind === 'vec') {
        current = current.elementType;
        continue;
      }
      if (current.kind === 'tuple') {
        const arity = current.valueTypes.length;
        const resolvedIdx = seg < 0 ? arity + seg : seg;
        if (resolvedIdx < 0 || resolvedIdx >= arity) {
          return {
            error: {
              code: 'TUPLE_INDEX_OUT_OF_BOUNDS',
              message: `Tuple index ${seg} is out of bounds for arity ${arity}.`,
            },
          };
        }
        current = current.valueTypes[resolvedIdx]!;
        continue;
      }
      if (current.kind === 'udt') {
        const structSpec = structs[current.name];
        if (structSpec && isTupleStruct(structSpec)) {
          const arity = structSpec.fields.length;
          const resolvedIdx = seg < 0 ? arity + seg : seg;
          if (resolvedIdx < 0 || resolvedIdx >= arity) {
            return {
              error: {
                code: 'TUPLE_STRUCT_INDEX_OUT_OF_BOUNDS',
                message: `Tuple struct "${current.name}" index ${seg} is out of bounds for arity ${arity}.`,
              },
            };
          }
          current = structSpec.fields[resolvedIdx]!.type;
          continue;
        }
      }
      return {
        error: {
          code: 'INTEGER_STEP_ON_NON_INDEXABLE',
          message: `Cannot use integer index ${seg} to step into type "${current.kind}".`,
        },
      };
    } else {
      // String segment: must step into a non-tuple struct UDT member
      if (current.kind !== 'udt') {
        return {
          error: {
            code: 'STRING_STEP_ON_NON_STRUCT',
            message: `Cannot use string key "${seg}" to step into type "${current.kind}".`,
          },
        };
      }
      const structSpec = structs[current.name];
      if (!structSpec) {
        return {
          error: {
            code: 'UNKNOWN_STRUCT_UDT',
            message: `UDT "${current.name}" is not a declared struct in the SEP-48 spec.`,
          },
        };
      }
      if (isTupleStruct(structSpec)) {
        return {
          error: {
            code: 'STRING_STEP_ON_TUPLE_STRUCT',
            message: `Struct "${current.name}" is a tuple struct (0..n-1) and must be indexed with integers, not "${seg}" (§2.1).`,
          },
        };
      }
      const field = structSpec.fields.find((f) => f.name === seg);
      if (!field) {
        return {
          error: {
            code: 'UNKNOWN_STRUCT_MEMBER',
            message: `Struct "${current.name}" has no member named "${seg}".`,
          },
        };
      }
      current = field.type;
    }
  }

  return { type: current };
}

function validateFunctionAgainstSpec(
  fnName: string,
  fnDesc: FunctionDescriptor,
  spec: Sep48Spec,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const structs = spec.structs ?? {};

  const matchingFns = spec.functions.filter((f) => f.name === fnName);
  if (matchingFns.length === 0) {
    issues.push({
      layer: 3,
      code: 'UNKNOWN_FUNCTION',
      message: `Function "${fnName}" does not exist in the SEP-48 spec.`,
      functionName: fnName,
    });
    return issues;
  }
  if (matchingFns.length > 1) {
    issues.push({
      layer: 3,
      code: 'DUPLICATE_SPEC_FUNCTION',
      message: `Multiple SEP-48 function entries named "${fnName}" exist (§4.3).`,
      functionName: fnName,
    });
    return issues;
  }

  const fnSpec = matchingFns[0]!;

  // Check `auth` path if present
  if (fnDesc.auth) {
    const authRes = resolveSpecPath(fnDesc.auth, fnSpec.inputs, structs);
    if (authRes.error) {
      issues.push({
        layer: 3,
        code: authRes.error.code,
        message: `Function "${fnName}" auth path error: ${authRes.error.message}`,
        functionName: fnName,
        path: `functions.${fnName}.auth`,
      });
    } else if (authRes.type?.kind !== 'address') {
      issues.push({
        layer: 3,
        code: 'AUTH_PATH_NOT_ADDRESS',
        message: `Function "${fnName}" auth path must terminate in type "address", got "${authRes.type?.kind}".`,
        functionName: fnName,
        path: `functions.${fnName}.auth`,
      });
    }
  }

  // Check fields
  const seenPaths = new Set<string>();
  const fields = fnDesc.fields ?? [];

  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    const fieldLoc = `functions.${fnName}.fields[${i}]`;
    const pathKey = JSON.stringify(field.path);

    if (seenPaths.has(pathKey)) {
      issues.push({
        layer: 3,
        code: 'DUPLICATE_FIELD_PATH',
        message: `Duplicate field path ${pathKey} in function "${fnName}" (§2.1).`,
        functionName: fnName,
        path: fieldLoc,
      });
    }
    seenPaths.add(pathKey);

    const resolved = resolveSpecPath(field.path, fnSpec.inputs, structs);
    if (resolved.error) {
      issues.push({
        layer: 3,
        code: resolved.error.code,
        message: `Field "${field.label}" path error: ${resolved.error.message}`,
        functionName: fnName,
        path: `${fieldLoc}.path`,
      });
    } else if (field.format && resolved.type) {
      const allowed = FORMAT_ACCEPTED_TYPES[field.format];
      if (!allowed.has(resolved.type.kind)) {
        issues.push({
          layer: 3,
          code: 'FORMAT_TYPE_MISMATCH',
          message: `Format "${field.format}" on field "${field.label}" does not accept SEP-48 type "${resolved.type.kind}".`,
          functionName: fnName,
          path: `${fieldLoc}.format`,
        });
      }
    }

    if (field.format === 'amount' && field.token && 'path' in field.token) {
      const tokenRes = resolveSpecPath(field.token.path, fnSpec.inputs, structs);
      if (tokenRes.error) {
        issues.push({
          layer: 3,
          code: tokenRes.error.code,
          message: `Field "${field.label}" token.path error: ${tokenRes.error.message}`,
          functionName: fnName,
          path: `${fieldLoc}.token.path`,
        });
      } else if (tokenRes.type?.kind !== 'address') {
        issues.push({
          layer: 3,
          code: 'TOKEN_PATH_NOT_ADDRESS',
          message: `Field "${field.label}" token.path must terminate in type "address", got "${tokenRes.type?.kind}".`,
          functionName: fnName,
          path: `${fieldLoc}.token.path`,
        });
      }
    }
  }

  return issues;
}

/**
 * 3-layer descriptor validator:
 *  Layer 1: Strict duplicate-key JSON parser + canonical printable ASCII check
 *  Layer 2: Appendix A JSON Schema (draft 2020-12 via ajv/dist/2020)
 *  Layer 3: Optional SEP-48 `contractspecv0` semantic validation
 */
export function validateDescriptor(
  rawJson: string,
  sep48Spec?: Sep48Spec | xdr.ScSpecEntry[],
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const functionValidity: Record<string, boolean> = {};

  // Layer 1
  const parsed = parseJsonStrict(rawJson);
  if (parsed.issues.length > 0 || parsed.value === undefined) {
    return {
      valid: false,
      issues: parsed.issues,
      functionValidity,
    };
  }

  const descriptorSha256 = sha256Utf8Hex(rawJson);

  // Layer 2: Appendix A draft 2020-12 schema
  const schemaOk = validateSchemaFn(parsed.value);
  if (!schemaOk) {
    for (const err of validateSchemaFn.errors ?? []) {
      issues.push({
        layer: 2,
        code: 'SCHEMA_VALIDATION_ERROR',
        message: `${err.instancePath || '/'} ${err.message ?? 'schema error'}`.trim(),
        path: err.instancePath || '/',
      });
    }
    return {
      valid: false,
      descriptorSha256,
      issues,
      functionValidity,
    };
  }

  const doc = parsed.value as DescriptorDocument;

  // Also check duplicate field paths even when sep48Spec is not provided
  if (!sep48Spec) {
    for (const [fnName, fnDesc] of Object.entries(doc.functions)) {
      const seen = new Set<string>();
      let fnOk = true;
      for (let i = 0; i < (fnDesc.fields ?? []).length; i++) {
        const key = JSON.stringify(fnDesc.fields![i]!.path);
        if (seen.has(key)) {
          fnOk = false;
          issues.push({
            layer: 3,
            code: 'DUPLICATE_FIELD_PATH',
            message: `Duplicate field path ${key} in function "${fnName}" (§2.1).`,
            functionName: fnName,
            path: `functions.${fnName}.fields[${i}]`,
          });
        }
        seen.add(key);
      }
      functionValidity[fnName] = fnOk;
    }

    return {
      valid: issues.length === 0,
      document: doc,
      descriptorSha256,
      issues,
      functionValidity,
    };
  }

  // Layer 3: SEP-48 semantic checks
  const normalizedSpec: Sep48Spec = Array.isArray(sep48Spec)
    ? parseSep48Entries(sep48Spec)
    : sep48Spec;

  for (const [fnName, fnDesc] of Object.entries(doc.functions)) {
    const fnIssues = validateFunctionAgainstSpec(fnName, fnDesc, normalizedSpec);
    functionValidity[fnName] = fnIssues.length === 0;
    issues.push(...fnIssues);
  }

  return {
    valid: issues.length === 0,
    document: doc,
    descriptorSha256,
    issues,
    functionValidity,
  };
}
