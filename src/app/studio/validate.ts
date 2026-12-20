'use server';
import { validateDescriptor, sha256Utf8Hex, type Sep48Spec } from '../../lib/pane-core';
import { localHash, localSpec } from '../../lib/demos';

export async function validate(json: string, remote?: { wasmHash: string; spec: Sep48Spec }) {
  const result = validateDescriptor(json, remote?.spec ?? localSpec);
  const hashes = result.document?.wasm_hashes;
  const hash = remote?.wasmHash ?? localHash;
  const bound = hashes?.some((h) => h.toLowerCase() === hash);
  const { issues } = bound ? result : validateDescriptor(json);
  if (remote && hashes && !bound)
    issues.push({
      layer: 3,
      code: 'WASM_BINDING',
      message: '§4.2 The descriptor does not include the resolved Wasm hash.',
    });
  return {
    issues,
    hash: sha256Utf8Hex(json),
    source: bound ? (remote ? 'RPC' : 'Local M1') : null,
    wasmHash: bound ? hash : hashes?.[0],
  };
}
