import { StudioWorkbench } from '../../components/StudioWorkbench';
import { registry } from '../../lib/registry-fs';
export default async function Studio({
  searchParams,
}: {
  searchParams: Promise<{ hash?: string }>;
}) {
  const entries = registry();
  const { hash } = await searchParams;
  return (
    <StudioWorkbench
      entries={entries}
      initial={
        entries.find((e) => e.wasmHash === hash) ??
        entries.find((e) => e.file === 'pane-registry.json')!
      }
    />
  );
}
