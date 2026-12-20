import { notFound } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Braces, CodeXml, Eye, ShieldCheck } from 'lucide-react';
import { registry } from '../../../lib/registry-fs';
import { Status } from '../../../components/RegistryList';
import { CopyButton } from '../../../components/CopyButton';
import { Terminal, TerminalLine } from '../../../components/ui/terminal';
import {
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
} from '../../../components/ui/disclosure';
import { ScrollReveal } from '../../../components/ui/scroll-reveal';
import { formatPlainProvenanceStatus, getContractPlainSummary } from '../../../lib/display';

export default async function ContractDetailPage({
  params,
}: {
  params: Promise<{ wasmHash: string }>;
}) {
  const { wasmHash } = await params;
  const entry = registry().find((e) => e.wasmHash === wasmHash.toLowerCase());
  if (!entry) notFound();

  const provenance = formatPlainProvenanceStatus(entry.status);
  const summary = getContractPlainSummary(entry.file);
  const previewHref = entry.file === 'pane-registry.json' ? '/preview?demo=0' : '/preview';

  const snippet = `import * as pane from "./src/lib/pane-core";

const descriptors = await fetch(new URL("/api/registry", paneOrigin)).then(r => r.json());
const preview = await pane.describe(txXdr, {
  networkPassphrase,
  contractWasmHashes: { [contractId]: resolvedHash },
  sep48Specs: { [resolvedHash]: spec },
  descriptors: descriptors
    .filter(d => d.file === "${entry.file}" && d.wasmHash === resolvedHash)
    .map(d => d.json),
});`;

  return (
    <div className="page-wrap">
      <Link className="back-link" href="/registry">
        <ArrowLeft className="icon-xs" aria-hidden="true" />
        <span>Back to verified contracts</span>
      </Link>

      <div className="page-header">
        <div>
          <h1>{entry.name}</h1>
          <p>{summary}</p>
          <div className="mt-3">
            <Status entry={entry} />
          </div>
        </div>

        <div className="controls-group">
          <Link className="secondary" href={previewHref}>
            <Eye className="icon-sm" aria-hidden="true" />
            <span>Try in preview</span>
          </Link>
          <Link className="primary" href={`/studio?hash=${entry.wasmHash}`}>
            <Braces className="icon-sm" aria-hidden="true" />
            <span>Open in builder</span>
          </Link>
        </div>
      </div>

      <ScrollReveal>
        <div className="panel">
          {/* Verification & Fingerprints */}
        <div className="panel-section">
          <div className="line mb-3">
            <h2>Verification details</h2>
            <span className={`status-pill tone-${provenance.tone}`} title={entry.status}>
              {provenance.tone === 'good' && <ShieldCheck className="icon-xs" aria-hidden="true" />}
              {provenance.tone === 'warn' && (
                <AlertTriangle className="icon-xs" aria-hidden="true" />
              )}
              <span>{provenance.label}</span>
            </span>
          </div>
          <p>{provenance.description}</p>

          <div className="field-list">
            <div className="field-row">
              <span className="field-label">Wasm hash</span>
              <code className="field-value">{entry.wasmHash}</code>
              <CopyButton value={entry.wasmHash} label="Copy Wasm hash" />
            </div>
            <div className="field-row">
              <span className="field-label">File fingerprint (SHA-256)</span>
              <code className="field-value">{entry.descriptor_sha256}</code>
              <CopyButton value={entry.descriptor_sha256} label="Copy SHA-256 fingerprint" />
            </div>
          </div>
        </div>

        {/* Developer integration */}
        <div className="panel-section">
          <h2 className="mb-2">Developer integration</h2>
          <p className="mb-4">
            Verify this contract&apos;s transactions in a wallet or app with a single read-only call.
          </p>
          <Terminal title="integrate.ts" copyValue={snippet} copyLabel="Copy integration snippet">
            {snippet.split('\n').map((line, idx) => (
              <TerminalLine key={idx}>{line || '\u00A0'}</TerminalLine>
            ))}
          </Terminal>
        </div>

        {/* Raw label file behind progressive disclosure */}
        <Disclosure>
          <DisclosureTrigger>
            <CodeXml className="icon-sm text-[var(--accent-ink)]" aria-hidden="true" />
            <span>View raw label file ({entry.file})</span>
          </DisclosureTrigger>
          <DisclosureContent>
            <div className="line mb-2">
              <span className="text-[14px] text-[var(--muted)]">
                Exact UTF-8 descriptor bytes hashed on-chain
              </span>
              <CopyButton value={entry.json} label="Copy raw label JSON" />
            </div>
            <pre className="code-pre">{entry.json}</pre>
          </DisclosureContent>
        </Disclosure>
        </div>
      </ScrollReveal>
    </div>
  );
}
