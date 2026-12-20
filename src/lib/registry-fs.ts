import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateDescriptor, sha256Utf8Hex } from './pane-core';

export function registry() {
  const dir = join(process.cwd(), 'registry/descriptors');
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const json = readFileSync(join(dir, file), 'utf8');
      const { document, issues } = validateDescriptor(json);
      const data = document ?? JSON.parse(json);
      const meta = data.x_pane_meta;
      return (data.wasm_hashes as string[]).map((wasmHash) => ({
        file,
        json,
        wasmHash,
        name: String(meta?.name ?? file),
        status: String(meta?.wasm_hash_status ?? 'unknown'),
        descriptor_sha256: sha256Utf8Hex(json),
        layer1: !issues.some((i) => i.layer === 1),
        layer2: !!document,
        issues: issues.filter((i) => i.layer < 3),
      }));
    });
}
export type Entry = ReturnType<typeof registry>[number];
