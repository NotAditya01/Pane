'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Braces,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type { Entry } from '../lib/registry-fs';
import type { Sep48Spec } from '../lib/pane-core';
import { validate } from '../app/studio/validate';
import {
  PANE_TESTNET_REGISTRY_ID,
  TRUSTLESS_WORK_TESTNET_ESCROW_ID,
  shortContractId,
  shortWasmHash,
  stellarExpertContractUrl,
} from '../lib/display';
import { CopyButton } from './CopyButton';
import { SegmentedControl, SegmentedPanel, type SegmentedOption } from './ui/animated-background';
import { Disclosure, DisclosureContent, DisclosureTrigger } from './ui/disclosure';
import { Terminal, TerminalLine } from './ui/terminal';
import { ScrollReveal } from './ui/scroll-reveal';

type EditorMode = 'simple' | 'json';

const editorModeOptions: readonly SegmentedOption<EditorMode>[] = [
  { id: 'simple', label: 'Simple form' },
  { id: 'json', label: 'Raw JSON' },
];
const editorModeOrder: readonly EditorMode[] = ['simple', 'json'];

type DescriptorField = {
  path: Array<string | number>;
  label: string;
  format?: string;
  [key: string]: unknown;
};

type DescriptorFn = {
  intent: string;
  auth?: Array<string | number>;
  fields?: DescriptorField[];
};

type ParsedDescriptor = {
  version?: number;
  wasm_hashes?: string[];
  functions?: Record<string, DescriptorFn>;
  x_pane_meta?: {
    name?: string;
    wasm_hash_status?: string;
    notes?: string;
    templates?: Record<string, string>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

const DEFAULT_TEMPLATES: Record<string, string> = {
  fund_escrow: 'Deposit {amount} into escrow',
  release_funds: 'Release escrow funds via {release_signer}',
  approve_milestone: 'Approve milestone #{milestone_index}',
  dispute_escrow: 'Open a dispute on this escrow',
  register: 'Register verified label for {wasm_hash}',
  revoke: 'Revoke label attestation for {wasm_hash}',
};

const SAMPLE_PLACEHOLDER_VALUES: Record<string, string> = {
  amount: '250 USDC',
  in_amount: '250 USDC',
  out_min: '248.5 XLM',
  signer: 'GABC...7K2M',
  curator: 'GDEF...9P4Q',
  release_signer: 'GABC...7K2M',
  approver: 'GABC...7K2M',
  receiver: 'GXYZ...3M8N',
  milestone_index: '1',
  engagement_id: 'ESC-204',
  wasm_hash: '3a9c01...7ff3d',
  descriptor_sha256: '66c3ac...86eee44',
  uri: 'https://.../label.json',
};

function defaultTemplateFor(fnName: string, fn?: DescriptorFn): string {
  if (DEFAULT_TEMPLATES[fnName]) return DEFAULT_TEMPLATES[fnName];
  const intent = fn?.intent?.trim() || fnName.replaceAll('_', ' ');
  const firstParam = fn?.fields?.[0]?.path?.[0];
  if (typeof firstParam === 'string') {
    return `${intent} ({${firstParam}})`;
  }
  return intent;
}

function renderTemplatePreview(template: string, fn?: DescriptorFn): string {
  const clean = template.trim();
  if (!clean) return fn?.intent || 'Plain-English preview appears here';
  return clean.replace(/\{([A-Za-z0-9_.-]+)\}/g, (_, key: string) => {
    const lower = key.toLowerCase();
    if (SAMPLE_PLACEHOLDER_VALUES[lower]) return SAMPLE_PLACEHOLDER_VALUES[lower];
    const matchedField = fn?.fields?.find(
      (f) => String(f.path[f.path.length - 1] ?? '').toLowerCase() === lower,
    );
    if (matchedField?.format === 'amount') return '250 USDC';
    if (lower.includes('amount')) return '250 USDC';
    if (lower.includes('address') || lower.includes('signer') || lower.includes('user')) {
      return 'GABC...7K2M';
    }
    return matchedField?.label ? `[${matchedField.label}]` : `[${key}]`;
  });
}

function safeParseDescriptor(raw: string): ParsedDescriptor | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as ParsedDescriptor;
  } catch {
    return null;
  }
}

function slugifyFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'pane-label'}.json`;
}

const CHECK_META = [
  {
    layer: 1,
    label: 'Format',
    spec: '§1',
    tooltip: 'Valid JSON with no duplicate keys and printable ASCII text (§1)',
  },
  {
    layer: 2,
    label: 'Schema',
    spec: 'Appendix A',
    tooltip: 'Matches the Contract Display Descriptor JSON Schema 2020-12 (Appendix A)',
  },
  {
    layer: 3,
    label: 'Matches contract',
    spec: '§4.3',
    tooltip: 'Function names and parameter paths match the contract SEP-48 interface (§4.3)',
  },
] as const;

export function StudioWorkbench({ entries, initial }: { entries: Entry[]; initial: Entry }) {
  const [json, setJson] = useState(initial.json);
  const [editorMode, setEditorMode] = useState<EditorMode>('simple');
  const [selectedFn, setSelectedFn] = useState<string>('');
  const [id, setId] = useState(
    initial.file === 'trustless-work-escrow.json' ? TRUSTLESS_WORK_TESTNET_ESCROW_ID : '',
  );
  const [network, setNetwork] = useState<'testnet' | 'mainnet'>('testnet');
  const [uri, setUri] = useState('');
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'good' | 'warn';
    text: string;
    detail?: string;
  } | null>(
    initial.file === 'pane-registry.json'
      ? {
          tone: 'good',
          text: 'Loaded Pane Registry (local Testnet build · 2 functions)',
          detail: shortWasmHash(initial.wasmHash),
        }
      : initial.file === 'trustless-work-escrow.json'
        ? {
            tone: 'warn',
            text: 'Loaded Trustless Work Escrow · Click Check contract to verify live Testnet functions.',
            detail: shortWasmHash(initial.wasmHash),
          }
        : null,
  );
  const [remote, setRemote] = useState<{ wasmHash: string; spec: Sep48Spec }>();
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<Awaited<ReturnType<typeof validate>>>();
  const [failed, setFailed] = useState(false);

  const parsedDoc = useMemo(() => safeParseDescriptor(json), [json]);
  const fnNames = useMemo(
    () => (parsedDoc?.functions ? Object.keys(parsedDoc.functions) : []),
    [parsedDoc],
  );

  const activeFnName = fnNames.includes(selectedFn) ? selectedFn : (fnNames[0] ?? '');
  const activeFn = activeFnName ? parsedDoc?.functions?.[activeFnName] : undefined;
  const appName = parsedDoc?.x_pane_meta?.name ?? '';
  const storedTemplate = activeFnName ? parsedDoc?.x_pane_meta?.templates?.[activeFnName] : undefined;
  const templateValue = storedTemplate ?? defaultTemplateFor(activeFnName, activeFn);
  const livePreviewSentence = renderTemplatePreview(templateValue, activeFn);

  const activeEntryFile = entries.find((e) => e.json === json)?.file;
  const escrowEntry = entries.find((e) => e.file === 'trustless-work-escrow.json');
  const registryEntry = entries.find((e) => e.file === 'pane-registry.json');
  const otherEntries = entries.filter(
    (e) => e.file !== 'trustless-work-escrow.json' && e.file !== 'pane-registry.json',
  );

  function clearRemote() {
    setStatusNotice(null);
    if (remote) {
      setRemote(undefined);
      setReport(undefined);
    }
  }

  useEffect(() => {
    let active = true;
    setFailed(false);
    const timer = setTimeout(
      () =>
        validate(json, remote)
          .then((r) => {
            if (active) setReport(r);
          })
          .catch(() => {
            if (active) setFailed(true);
          }),
      220,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [json, remote]);

  function updateDescriptor(mutator: (draft: ParsedDescriptor) => void) {
    const base = safeParseDescriptor(json);
    if (!base) return;
    const draft = JSON.parse(JSON.stringify(base)) as ParsedDescriptor;
    mutator(draft);
    setReport(undefined);
    setJson(`${JSON.stringify(draft, null, 2)}\n`);
  }

  async function lookup(targetId = id, targetNetwork = network, labelName?: string) {
    const trimmed = targetId.trim();
    if (!trimmed) return;
    setChecking(true);
    clearRemote();
    try {
      const res = await fetch(
        '/api/contract/' + encodeURIComponent(trimmed) + '?network=' + targetNetwork,
      );
      const data = await res.json();
      if (res.ok && data.spec) {
        const fnCount = Object.keys(data.spec.functions ?? {}).length;
        setReport(undefined);
        setRemote({ spec: data.spec, wasmHash: data.wasmHash });
        setStatusNotice({
          tone: 'good',
          text: `${labelName ? `${labelName} loaded` : 'Contract loaded'} on ${
            targetNetwork === 'mainnet' ? 'Mainnet' : 'Testnet'
          } · ${fnCount} function${fnCount === 1 ? '' : 's'} found`,
          detail: data.wasmHash ? shortWasmHash(data.wasmHash) : undefined,
        });
      } else {
        setStatusNotice({
          tone: 'warn',
          text: data.error || 'Could not load that contract. Check the address and network.',
        });
      }
    } catch {
      setStatusNotice({
        tone: 'warn',
        text: 'Could not reach Stellar right now. Try again in a moment.',
      });
    } finally {
      setChecking(false);
    }
  }

  function loadSampleEscrow() {
    if (escrowEntry) {
      setJson(escrowEntry.json);
      setSelectedFn('');
      setReport(undefined);
    }
    setNetwork('testnet');
    setId(TRUSTLESS_WORK_TESTNET_ESCROW_ID);
    void lookup(TRUSTLESS_WORK_TESTNET_ESCROW_ID, 'testnet', 'Trustless Work Escrow');
  }

  function loadSampleRegistry() {
    if (!registryEntry) return;
    setRemote(undefined);
    setReport(undefined);
    setNetwork('testnet');
    setId('');
    setJson(registryEntry.json);
    setSelectedFn('');
    setStatusNotice({
      tone: 'good',
      text: 'Loaded Pane Registry (local Testnet build · 2 functions)',
      detail: shortWasmHash(registryEntry.wasmHash),
    });
  }

  function loadOtherSample(entry: Entry) {
    setRemote(undefined);
    setReport(undefined);
    setId('');
    setJson(entry.json);
    setSelectedFn('');
    setStatusNotice({
      tone: 'warn',
      text: `Loaded ${entry.name} draft · Paste its deployed contract address above to check live functions.`,
      detail: shortWasmHash(entry.wasmHash),
    });
  }

  function downloadJson() {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = slugifyFilename(appName || activeEntryFile?.replace(/\.json$/, '') || 'pane-label');
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const registryFlag = network === 'testnet' ? PANE_TESTNET_REGISTRY_ID : '"$PANE_REGISTRY"';
  const base = `stellar contract invoke --network ${network} --id ${registryFlag} --source "$IDENTITY" -- `;
  const args = ` --curator "$CURATOR" --wasm_hash ${report?.wasmHash ?? '<wasm_hash>'}`;
  const ready = Boolean(report?.wasmHash && report.source && !report.issues.length);
  const quoted = `'${uri.replaceAll("'", "'\\''")}'`;

  const registerCmd = `${base}register${args} --descriptor_sha256 ${report?.hash ?? '<sha256>'} --uri ${uri ? quoted : '"$URI"'}`;
  const revokeCmd = `${base}revoke${args}`;

  return (
    <div className="page-wrap">
      <div className="page-header">
        <div>
          <h1>Label builder</h1>
          <p>
            Describe what your Stellar contract does in plain English, check it against deployed
            code, and publish it on Testnet.
          </p>
        </div>

        <a
          className="testnet-pill"
          href={stellarExpertContractUrl(PANE_TESTNET_REGISTRY_ID, 'testnet')}
          target="_blank"
          rel="noreferrer"
        >
          <span className="status-dot" aria-hidden="true" />
          <span>Registry · {shortContractId(PANE_TESTNET_REGISTRY_ID)}</span>
          <ExternalLink className="icon-xs" aria-hidden="true" />
        </a>
      </div>

      <div className="step-stack">
        {/* Step 1: Choose a contract */}
        <form
          className="panel panel-section"
          onSubmit={(e) => {
            e.preventDefault();
            void lookup();
          }}
        >
          <div className="step-header">
            <span className="step-number">1</span>
            <div>
              <h2>Choose a contract</h2>
              <p>Start with a live sample or paste any Stellar contract address or Wasm hash.</p>
            </div>
          </div>

          <div className="sample-chips" role="group" aria-label="Sample contracts">
            <span className="sample-chips-label">Samples:</span>
            {escrowEntry && (
              <button
                type="button"
                className="sample-chip"
                data-active={activeEntryFile === 'trustless-work-escrow.json' ? 'true' : undefined}
                disabled={checking}
                onClick={loadSampleEscrow}
              >
                <Sparkles className="icon-xs" aria-hidden="true" />
                <span>Trustless Work Escrow</span>
              </button>
            )}
            {registryEntry && (
              <button
                type="button"
                className="sample-chip"
                data-active={activeEntryFile === 'pane-registry.json' ? 'true' : undefined}
                disabled={checking}
                onClick={loadSampleRegistry}
              >
                <CheckCircle2 className="icon-xs" aria-hidden="true" />
                <span>Pane Registry</span>
              </button>
            )}
            {otherEntries.map((entry) => (
              <button
                key={entry.file}
                type="button"
                className="sample-chip"
                data-active={activeEntryFile === entry.file ? 'true' : undefined}
                disabled={checking}
                onClick={() => loadOtherSample(entry)}
              >
                <span>{entry.name}</span>
              </button>
            ))}
          </div>

          <div className="lookup-row">
            <input
              id="target"
              className="text-input"
              aria-label="Contract address or Wasm hash"
              disabled={checking}
              value={id}
              placeholder="Paste C… contract address or 64-character Wasm hash"
              onChange={(e) => {
                clearRemote();
                setId(e.target.value);
              }}
            />
            <select
              className="select-input"
              aria-label="Network"
              disabled={checking}
              value={network}
              onChange={(e) => {
                clearRemote();
                setNetwork(e.target.value === 'mainnet' ? 'mainnet' : 'testnet');
              }}
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet</option>
            </select>
            <button type="submit" className="primary" disabled={checking || !id.trim()}>
              {checking ? (
                <Loader2 className="icon-sm spin" aria-hidden="true" />
              ) : (
                <Search className="icon-sm" aria-hidden="true" />
              )}
              <span>{checking ? 'Checking…' : 'Check contract'}</span>
            </button>
          </div>

          {statusNotice && (
            <div
              role="status"
              className={`studio-status-strip ${
                statusNotice.tone === 'good'
                  ? 'studio-status-strip-good'
                  : 'studio-status-strip-warn'
              }`}
            >
              <span className="studio-inline-status-main">
                {statusNotice.tone === 'good' ? (
                  <CheckCircle2 className="icon-sm" aria-hidden="true" />
                ) : (
                  <AlertCircle className="icon-sm" aria-hidden="true" />
                )}
                <span>{statusNotice.text}</span>
              </span>
              {statusNotice.detail && (
                <code className="mono text-sm">Wasm {statusNotice.detail}</code>
              )}
            </div>
          )}
        </form>

        {/* Step 2: Write the label */}
        <ScrollReveal>
          <section className="panel panel-section">
            <div className="step-header-bar">
              <div className="step-header mb-0">
                <span className="step-number">2</span>
                <div>
                  <h2>Write the label</h2>
                  <p>
                    Edit the plain-English text wallets show to signers, or switch to Raw JSON
                    anytime.
                  </p>
                </div>
              </div>

              <SegmentedControl
                options={editorModeOptions}
                value={editorMode}
                onChange={setEditorMode}
                ariaLabel="Label editor mode"
              />
            </div>

            <SegmentedPanel activeKey={editorMode} order={editorModeOrder}>
              {editorMode === 'simple' ? (
            parsedDoc ? (
              <div className="simple-form">
                <div className="simple-form-grid">
                  <label className="form-field">
                    <span className="form-label">Contract / app name</span>
                    <input
                      className="text-input"
                      value={appName}
                      placeholder="e.g. Trustless Work Escrow"
                      onChange={(e) => {
                        const nextName = e.target.value;
                        updateDescriptor((draft) => {
                          draft.x_pane_meta = { ...(draft.x_pane_meta ?? {}), name: nextName };
                        });
                      }}
                    />
                  </label>

                  <div className="form-field">
                    <span className="form-label">Selected function</span>
                    {fnNames.length > 0 ? (
                      <div className="fn-tabs" role="tablist" aria-label="Contract functions">
                        {fnNames.map((fn) => {
                          const active = fn === activeFnName;
                          return (
                            <button
                              key={fn}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              className="fn-tab mono"
                              data-active={active ? 'true' : undefined}
                              onClick={() => setSelectedFn(fn)}
                            >
                              {fn}()
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[14px]">
                        No functions defined yet. Switch to Raw JSON to add one.
                      </p>
                    )}
                  </div>
                </div>

                {activeFn && (
                  <div className="simple-form-grid">
                    <label className="form-field">
                      <span className="form-label">Plain-English action title</span>
                      <input
                        className="text-input"
                        value={activeFn.intent ?? ''}
                        placeholder="e.g. Fund escrow"
                        onChange={(e) => {
                          const nextIntent = e.target.value;
                          updateDescriptor((draft) => {
                            if (draft.functions?.[activeFnName]) {
                              draft.functions[activeFnName]!.intent = nextIntent;
                            }
                          });
                        }}
                      />
                    </label>

                    <label className="form-field">
                      <span className="form-label">Template sentence</span>
                      <input
                        className="text-input"
                        value={templateValue}
                        placeholder="e.g. Deposit {amount} into escrow"
                        onChange={(e) => {
                          const nextTemplate = e.target.value;
                          updateDescriptor((draft) => {
                            const prevMeta = draft.x_pane_meta ?? {};
                            draft.x_pane_meta = {
                              ...prevMeta,
                              templates: {
                                ...(prevMeta.templates ?? {}),
                                [activeFnName]: nextTemplate,
                              },
                            };
                          });
                        }}
                      />
                    </label>
                  </div>
                )}

                {activeFn && (
                  <div className="wallet-preview-well" aria-live="polite">
                    <span className="wallet-preview-label">
                      <Eye className="icon-xs" aria-hidden="true" />
                      <span>Live wallet preview</span>
                    </span>
                    <div className="wallet-preview-main">
                      <strong className="wallet-preview-sentence">{livePreviewSentence}</strong>
                      <span className="wallet-preview-meta">
                        {appName || 'Unnamed contract'} ·{' '}
                        <code className="mono">{activeFnName}()</code>
                      </span>
                    </div>
                  </div>
                )}

                {activeFn?.fields && activeFn.fields.length > 0 && (
                  <div className="field-labels-box">
                    <span className="form-label mb-2 block">Shown parameter labels</span>
                    <div className="field-labels-grid">
                      {activeFn.fields.map((field, idx) => (
                        <label key={`${activeFnName}-${idx}`} className="field-label-item">
                          <code className="mono text-sm text-[var(--muted)]">
                            {field.path.join('.')}
                          </code>
                          <input
                            className="text-input text-input-sm"
                            value={field.label}
                            aria-label={`Label for ${field.path.join('.')}`}
                            onChange={(e) => {
                              const nextLabel = e.target.value;
                              updateDescriptor((draft) => {
                                const targetField = draft.functions?.[activeFnName]?.fields?.[idx];
                                if (targetField) targetField.label = nextLabel;
                              });
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="studio-status-strip studio-status-strip-warn mt-4">
                <span className="studio-inline-status-main">
                  <AlertCircle className="icon-sm" aria-hidden="true" />
                  <span>Your JSON has a syntax error, so Simple form cannot parse it yet.</span>
                </span>
                <button type="button" className="secondary" onClick={() => setEditorMode('json')}>
                  Fix in Raw JSON
                </button>
              </div>
            )
          ) : (
            <div className="mt-4">
              <div className="line mb-2">
                <span className="section-heading">
                  <Braces className="icon-sm" aria-hidden="true" />
                  <span>Raw descriptor JSON</span>
                </span>
                <CopyButton value={json} label="Copy JSON" />
              </div>

              <textarea
                className="code-textarea h-[360px]"
                aria-label="Label JSON editor"
                spellCheck={false}
                value={json}
                onChange={(e) => {
                  setReport(undefined);
                  setJson(e.target.value);
                }}
              />
            </div>
          )}
            </SegmentedPanel>

          {/* Compact 3-check live bar */}
          <div className="checks-section" aria-live="polite">
            <div className="checks-bar">
              {CHECK_META.map((check) => {
                const issues = report?.issues.filter((i) => i.layer === check.layer) ?? [];
                const blocked = report?.issues.some((i) => i.layer < check.layer) ?? false;
                const waiting = !report || blocked || (check.layer === 3 && !report.source);
                const passed = Boolean(report) && !issues.length && !waiting;
                const stateClass = issues.length
                  ? 'check-item-bad'
                  : passed
                    ? 'check-item-good'
                    : 'check-item-muted';

                return (
                  <div key={check.label} className={`check-item ${stateClass}`} title={check.tooltip}>
                    <span className="inline-flex shrink-0" aria-hidden="true">
                      {passed ? (
                        <Check className="icon-xs" />
                      ) : issues.length ? (
                        <X className="icon-xs" />
                      ) : (
                        <Clock className="icon-xs" />
                      )}
                    </span>
                    <span className="check-pill-label">{check.label}</span>
                    <span className="check-pill-state">
                      {issues.length
                        ? 'Fix needed'
                        : passed
                          ? check.layer === 3 && report?.source
                            ? report.source
                            : 'OK'
                          : 'Waiting'}
                    </span>
                    <span className="check-pill-spec">{check.spec}</span>
                  </div>
                );
              })}
            </div>

            {failed && (
              <p className="mt-2 text-[14px] text-[var(--bad-ink)]">
                Validation unavailable right now. Edit any field to retry.
              </p>
            )}

            {report && report.issues.length > 0 && (
              <div className="mt-3 grid gap-2">
                {report.issues.map((issue, idx) => (
                  <div key={`${issue.code}-${idx}`} className="risk-notice tone-bad mt-0">
                    <ShieldAlert className="icon-sm mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="risk-notice-body">
                      <strong className="mono">{issue.code}</strong>{' '}
                      {issue.path && <span className="mono">{issue.path} </span>}
                      {issue.message}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {report && (
              <div className="fingerprint-row">
                <span className="text-[14px] text-[var(--muted)]">
                  SHA-256 fingerprint:{' '}
                  <code className="mono text-[var(--ink)]">{shortWasmHash(report.hash)}</code>
                </span>
                <CopyButton value={report.hash} label="Copy full SHA-256" />
              </div>
            )}
          </div>
        </section>
        </ScrollReveal>

        {/* Step 3: Publish on Testnet / Mainnet */}
        <ScrollReveal delay={0.04}>
          <section className="panel">
          <div className="panel-section">
            <div className="step-header">
              <span className="step-number">3</span>
              <div>
                <h2>Publish on {network === 'testnet' ? 'Testnet' : 'Mainnet'}</h2>
                <p>Follow these three steps to register your verified label on-chain.</p>
              </div>
            </div>

            <ol className="publish-checklist">
              <li className="publish-item">
                <div className="publish-item-head">
                  <span className="publish-item-title">1. Download or copy the JSON file</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button type="button" className="secondary" onClick={downloadJson}>
                      <Download className="icon-sm" aria-hidden="true" />
                      <span>Download .json</span>
                    </button>
                    <CopyButton value={json} label="Copy JSON file" />
                  </div>
                </div>
              </li>

              <li className="publish-item">
                <label className="block">
                  <span className="publish-item-title block mb-2">
                    2. Host it at a public URL and paste it below
                  </span>
                  <input
                    className="text-input"
                    value={uri}
                    placeholder="https://raw.githubusercontent.com/your-org/repo/main/label.json"
                    onChange={(e) => setUri(e.target.value)}
                  />
                </label>
              </li>

              <li className="publish-item">
                <span className="publish-item-title block mb-2">
                  3. Run this command in your terminal
                </span>
                {ready ? (
                  <Terminal
                    title={`register · ${network}`}
                    copyValue={registerCmd}
                    copyLabel="Copy register command"
                  >
                    <TerminalLine>{registerCmd}</TerminalLine>
                  </Terminal>
                ) : (
                  <div className="studio-status-strip studio-status-strip-warn mt-1">
                    <span className="studio-inline-status-main">
                      <Clock className="icon-sm" aria-hidden="true" />
                      <span>
                        Pass all 3 checks in Step 2 (including choosing a contract in Step 1) to
                        generate your ready-to-run command.
                      </span>
                    </span>
                  </div>
                )}
              </li>
            </ol>
          </div>

          {ready && (
            <Disclosure>
              <DisclosureTrigger>
                <ShieldAlert className="icon-sm text-[var(--bad-ink)]" aria-hidden="true" />
                <span>Need to withdraw this label later? View revoke command</span>
              </DisclosureTrigger>
              <DisclosureContent>
                <p className="mb-3 text-[14px]">
                  Run this command with the same curator identity to immediately revoke the label on{' '}
                  {network === 'testnet' ? 'Testnet' : 'Mainnet'}.
                </p>
                <Terminal
                  title={`revoke · ${network}`}
                  copyValue={revokeCmd}
                  copyLabel="Copy revoke command"
                >
                  <TerminalLine>{revokeCmd}</TerminalLine>
                </Terminal>
              </DisclosureContent>
            </Disclosure>
          )}
        </section>
        </ScrollReveal>
      </div>
    </div>
  );
}
