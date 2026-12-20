import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Braces,
  CheckCircle2,
  FileJson,
  ShieldCheck,
} from 'lucide-react';
import type { Entry } from '../lib/registry-fs';
import {
  formatPlainProvenanceStatus,
  getContractPlainSummary,
  shortWasmHash,
} from '../lib/display';
import { CopyButton } from './CopyButton';
import { ScrollReveal } from './ui/scroll-reveal';

export function Status({ entry: e }: { entry: Entry }) {
  const provenance = formatPlainProvenanceStatus(e.status);
  return (
    <div className="flex flex-wrap gap-2">
      <span className={`status-pill tone-${provenance.tone}`} title={e.status}>
        {provenance.tone === 'good' && <ShieldCheck className="icon-xs" aria-hidden="true" />}
        {provenance.tone === 'warn' && <AlertTriangle className="icon-xs" aria-hidden="true" />}
        <span>{provenance.label}</span>
      </span>
      <span className={`status-pill ${e.layer2 ? 'tone-good' : 'tone-bad'}`}>
        {e.layer2 && <CheckCircle2 className="icon-xs" aria-hidden="true" />}
        <span>{e.layer2 ? 'Format valid' : 'Invalid file'}</span>
      </span>
    </div>
  );
}

export function RegistryList({ entries }: { entries: Entry[] }) {
  return (
    <ScrollReveal>
      <div className="panel">
        {entries.map((e) => (
        <div className="registry-row" key={e.wasmHash}>
          <div className="registry-row-main">
            <Link className="registry-row-title" href={`/registry/${e.wasmHash}`}>
              <FileJson className="icon-sm text-[var(--accent-ink)]" aria-hidden="true" />
              <span>{e.name}</span>
            </Link>
            <p className="registry-row-summary">{getContractPlainSummary(e.file)}</p>
            <div className="registry-hash-line">
              <span>Wasm hash:</span>
              <code className="mono" title={e.wasmHash}>
                {shortWasmHash(e.wasmHash)}
              </code>
              <CopyButton value={e.wasmHash} label={`Copy Wasm hash for ${e.name}`} />
            </div>
          </div>

          <div className="registry-row-side">
            <Status entry={e} />
            <Link
              className="secondary"
              href={`/studio?hash=${e.wasmHash}`}
              aria-label={`Edit ${e.name} in builder`}
            >
              <Braces className="icon-xs" aria-hidden="true" />
              <span>Builder</span>
            </Link>
            <Link
              className="secondary"
              href={`/registry/${e.wasmHash}`}
              aria-label={`Inspect ${e.name}`}
            >
              <span>Details</span>
              <ArrowUpRight className="icon-xs" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ))}
      </div>
    </ScrollReveal>
  );
}
