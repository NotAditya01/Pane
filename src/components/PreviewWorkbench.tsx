'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Braces,
  CircleCheck,
  CodeXml,
  ExternalLink,
  Globe2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { languages, translate, type Lang } from '../lib/i18n';
import type { DescribeResult } from '../lib/pane-core';
import {
  PANE_TESTNET_REGISTRY_ID,
  formatReflectorUsdDisplay,
  formatRiskFlagPlain,
  shortContractId,
  stellarExpertContractUrl,
} from '../lib/display';
import { AuthTree, Args } from './AuthTree';
import { TrustBadge } from './TrustBadge';
import { CopyButton } from './CopyButton';
import { SegmentedControl, SegmentedPanel } from './ui/animated-background';
import { Disclosure, DisclosureContent, DisclosureTrigger } from './ui/disclosure';
import { ScrollReveal } from './ui/scroll-reveal';

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

const presets = [
  ['Verified contract call', 'Active, verified label', 'good'],
  ['Unlimited token access', 'Flags open-ended USDC spending', 'warn'],
  ['Hidden extra action', 'Catches a sneaky nested call', 'warn'],
  ['Revoked label demo', 'Simulates pulling a label live', 'bad'],
] as const;

const languageOptions = languages.map((id) => ({ id, label: id }));

type Result = DescribeResult & { demo: number | null };

function getResultKey(r?: Result) {
  const first = r?.invocations[0] ?? r?.authEntries[0]?.root.invocation;
  return first ? `${first.contractId}:${first.functionName}:${first.mode}` : 'empty';
}

export function PreviewWorkbench({
  demos,
  initialDemo = 0,
}: {
  demos: string[];
  initialDemo?: number;
}) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const safeInitial = initialDemo >= 0 && initialDemo < demos.length ? initialDemo : 0;
  const [lang, setLang] = useState<Lang>('EN');
  const t = (s: string) => translate(lang, s);
  const [tx, setTx] = useState(demos[safeInitial]!);
  const [network, setNetwork] = useState<'testnet' | 'mainnet'>('testnet');
  const [revoked, setRevoked] = useState(false);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const current = useRef(0);

  const selected = network === 'testnet' ? demos.indexOf(tx.replace(/\s/g, '')) : -1;
  const resultKey = `${selected}-${network}-${revoked}-${result?.trust?.state ?? 'none'}-${getResultKey(result)}`;

  function reset() {
    current.current++;
    setResult(undefined);
    setBusy(false);
    setError('');
    setRevoked(false);
  }

  async function run(txXdr: string, net: string, skipCache = false, demoRevoked = false) {
    const id = ++current.current;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/describe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txXdr, network: net, skipCache, demoRevoked }),
      });
      const data = await response.json();
      if (current.current === id) {
        if (response.ok) setResult(data);
        else {
          setResult(undefined);
          setError(data.error || 'Preview unavailable.');
        }
      }
    } catch {
      if (current.current === id) {
        setResult(undefined);
        setError('Unable to reach the preview service.');
      }
    } finally {
      if (current.current === id) setBusy(false);
    }
  }

  useEffect(() => {
    void run(demos[safeInitial]!, 'testnet');
  }, [demos, safeInitial]);

  const hasAuthMismatch =
    result?.riskFlags.some((f) => f.code === 'AUTH_MISMATCH_FREIGHTER_2196') ?? false;
  const hasInfiniteAllowance =
    result?.riskFlags.some((f) => f.code === 'INFINITE_ALLOWANCE') ?? false;
  const isRevokedOrMismatch =
    result?.trust?.state === 'REVOKED_DESCRIPTOR' ||
    result?.trust?.state === 'DESCRIPTOR_HASH_MISMATCH';

  const calls = result?.invocations.length
    ? result.invocations
    : result?.authEntries.map((e) => e.root.invocation);

  const verdictTone: 'good' | 'warn' | 'bad' | 'neutral' = isRevokedOrMismatch
    ? 'bad'
    : hasInfiniteAllowance || hasAuthMismatch
      ? 'warn'
      : result?.trust?.state === 'TRUSTED_ATTESTATION'
        ? 'good'
        : 'neutral';

  const verdictLabel = isRevokedOrMismatch
    ? t('Label revoked')
    : hasInfiniteAllowance
      ? t('Unlimited spending permission')
      : hasAuthMismatch
        ? t('Hidden action mismatch')
        : t('What this transaction does');

  return (
    <div className="page-wrap" lang={lang.toLowerCase()}>
      <div className="page-header">
        <div>
          <h1>{t('Transaction preview')}</h1>
          <p>{t('See what a Stellar transaction does in plain English before you sign.')}</p>
        </div>

        <div className="controls-group">
          <SegmentedControl
            options={languageOptions}
            value={lang}
            onChange={setLang}
            ariaLabel={t('Display language')}
          />
          <label className="network-select-wrap">
            <Globe2 className="icon-sm" aria-hidden="true" />
            <select
              aria-label="Network"
              value={network}
              onChange={(e) => {
                const nextNet = e.target.value === 'mainnet' ? 'mainnet' : 'testnet';
                reset();
                setNetwork(nextNet);
              }}
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet</option>
            </select>
          </label>
        </div>
      </div>

      {/* Plain-English Sample Picker */}
      <div className="scenario-grid" role="group" aria-label={t('Sample transactions')}>
        {presets.map(([name, note, tone], i) => (
          <button
            key={name}
            type="button"
            className="scenario-btn"
            aria-pressed={selected === i}
            onClick={() => {
              reset();
              setNetwork('testnet');
              setTx(demos[i]!);
              setRawOpen(false);
              void run(demos[i]!, 'testnet', true, false);
            }}
          >
            <span className={`scenario-dot scenario-dot-${tone}`} aria-hidden="true" />
            <span>
              <span className="scenario-title">{t(name)}</span>
              <span className="scenario-sub">{t(note)}</span>
            </span>
          </button>
        ))}
      </div>

      {/* Primary Answer First: Signing Sheet */}
      <ScrollReveal>
        <div className="panel" aria-live="polite">
          <SegmentedPanel activeKey={lang} order={languages}>
            <div className={`verdict-banner tone-${verdictTone}`}>
          <span className="verdict-banner-left">
            {verdictTone === 'good' && <ShieldCheck className="icon-md" aria-hidden="true" />}
            {verdictTone === 'warn' && <TriangleAlert className="icon-md" aria-hidden="true" />}
            {verdictTone === 'bad' && <ShieldAlert className="icon-md" aria-hidden="true" />}
            {verdictTone === 'neutral' && <CodeXml className="icon-md" aria-hidden="true" />}
            <span>{verdictLabel}</span>
          </span>

          {result && !!calls?.length && (
            <TrustBadge
              state={result.trust?.state}
              sac={calls.every((c) => c.isSacBuiltIn)}
              translate={t}
            />
          )}
        </div>

        <div className="panel-section">
          {selected >= 0 && (
            <div className="fixture-strip">
              <span>
                <strong>{t('Sample transaction')}</strong> · {t('Live trust check from Testnet')}
              </span>
              <a
                href={stellarExpertContractUrl(PANE_TESTNET_REGISTRY_ID, 'testnet')}
                target="_blank"
                rel="noreferrer"
              >
                <span className="mono">{shortContractId(PANE_TESTNET_REGISTRY_ID)}</span>
                <ExternalLink className="icon-xs" aria-hidden="true" />
              </a>
            </div>
          )}

          {selected === 3 && (
            <div className={`revoke-strip ${revoked ? 'tone-bad' : 'tone-neutral'}`}>
              <div>
                <span className="revoke-bar-title">{t('Simulate revocation')}</span>
                <span className="revoke-bar-sub">
                  {t('Test what a wallet shows if the author revokes this label.')}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={revoked}
                className="toggle-switch"
                disabled={busy}
                onClick={() => {
                  const next = !revoked;
                  setRevoked(next);
                  void run(tx, network, true, next);
                }}
              >
                <span className="toggle-knob" aria-hidden="true" />
                <span>{revoked ? t('Revoked') : t('Active')}</span>
              </button>
            </div>
          )}

          {error && (
            <div role="alert" className="risk-notice tone-bad mb-4">
              <ShieldAlert className="icon-sm mt-0.5 shrink-0" aria-hidden="true" />
              <div className="risk-notice-body">{error}</div>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {result ? (
              <motion.div
                key={resultKey}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: EASE }}
              >
                {!calls?.length && <p>{t('No Soroban contract calls found.')}</p>}

                {calls?.map((call, i) => (
                  <div key={i} className={i > 0 ? 'mt-6 pt-6 border-t border-[var(--border)]' : ''}>
                    <h2 className="intent-headline">
                      {call.intent ? t(call.intent) : t('Unlabeled action')}
                    </h2>
                    <div className="intent-sub">
                      {!call.intent ? (
                        <span>
                          {t('No verified description available')} ·{' '}
                          <code className="mono">{call.functionName}()</code>
                        </span>
                      ) : (
                        <code className="mono">{call.functionName}()</code>
                      )}
                    </div>

                    {call.fallbackReason && <p className="mt-2">{call.fallbackReason}</p>}
                    {call.sacAssetDisplay && (
                      <code className="block mt-2 text-sm text-[var(--muted)]">
                        {call.sacAssetDisplay}
                      </code>
                    )}

                    <div className="field-list">
                      {call.fields.map((field, j) => {
                        const usd = field.usdEstimate
                          ? formatReflectorUsdDisplay(field.usdEstimate.usdEstimate, {
                              isInfiniteAllowance:
                                hasInfiniteAllowance && field.format === 'amount',
                              unlimitedLabel: t('Unlimited'),
                              estimateLabel: t('Reflector estimate'),
                            })
                          : null;

                        return (
                          <div className="field-row" key={j}>
                            <span className="field-label">{t(field.label)}</span>
                            <div>
                              <code className="field-value">{field.formattedValue}</code>
                              {field.unscaled && (
                                <span className="block text-sm text-[var(--muted)] mt-1">
                                  Unscaled raw integer
                                </span>
                              )}
                              {field.unverifiedMetadata && (
                                <span className="block text-sm text-[var(--warn-ink)] mt-1">
                                  Unverified token metadata
                                </span>
                              )}
                              {field.token?.issuer && (
                                <code className="block text-sm text-[var(--muted)] mt-1 break-all">
                                  Issuer {field.token.issuer}
                                </code>
                              )}
                              {usd &&
                                (usd.isUnlimited ? (
                                  <div
                                    className="usd-unlimited"
                                    title={`${t('Exact estimate')}: ${usd.exactFormatted}`}
                                  >
                                    {usd.headline}
                                  </div>
                                ) : (
                                  <div className="usd-callout tabular-nums">{usd.headline}</div>
                                ))}
                            </div>
                            <CopyButton label={`Copy ${field.label}`} value={field.formattedValue} />
                          </div>
                        );
                      })}
                    </div>

                    {call.omittedParameterCount > 0 && (
                      <p className="mt-3 text-[14px]">
                        {call.omittedParameterCount} extra argument(s) hidden from summary. Open raw
                        XDR below to inspect.
                      </p>
                    )}
                  </div>
                ))}
              </motion.div>
            ) : (
              <motion.p
                key={busy ? 'loading' : 'idle'}
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.14 }}
              >
                {busy ? t('Decoding transaction…') : t('Run preview to inspect the transaction.')}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* Risk Checks Section */}
        {result && (
          <div className="panel-section">
            <div className="line">
              <span className="section-heading">
                <TriangleAlert className="icon-sm" aria-hidden="true" />
                <span>{t('Risk checks')}</span>
              </span>
              {!result.riskFlags.length && !!calls?.length && (
                <span className="status-pill tone-good">
                  <CircleCheck className="icon-xs" aria-hidden="true" />
                  <span>{t('No risks flagged')}</span>
                </span>
              )}
            </div>

            {result.riskFlags.map((flag, i) => {
              const plain = formatRiskFlagPlain(flag.code);
              const toneClass =
                flag.severity === 'HIGH'
                  ? 'tone-bad'
                  : flag.severity === 'MEDIUM'
                    ? 'tone-warn'
                    : 'tone-neutral';
              return (
                <div key={`${flag.code}-${i}`} className={`risk-notice ${toneClass}`}>
                  {flag.severity === 'HIGH' ? (
                    <ShieldAlert className="icon-sm mt-0.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <TriangleAlert className="icon-sm mt-0.5 shrink-0" aria-hidden="true" />
                  )}
                  <div className="risk-notice-body">
                    <div className="risk-notice-head">
                      <span className="risk-notice-title">{t(plain.title)}</span>
                      <span
                        className="risk-notice-code"
                        title={`Technical code: ${plain.technicalCode}`}
                      >
                        {plain.technicalCode}
                      </span>
                    </div>
                    <div>{flag.message}</div>
                  </div>
                </div>
              );
            })}

            <div className="line mt-5">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => run(tx, network, true, revoked)}
              >
                <RefreshCw className={busy ? 'icon-sm spin' : 'icon-sm'} aria-hidden="true" />
                <span>{t('Refresh on-chain status')}</span>
              </button>

              {!rawOpen && (
                <button type="button" className="inline-link" onClick={() => setRawOpen(true)}>
                  <span>{t('Paste your own transaction XDR')}</span>
                  <ArrowRight className="icon-xs" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Progressive Disclosure: Raw XDR input, decoded ScVal args & Auth tree */}
        <Disclosure open={rawOpen} onOpenChange={setRawOpen}>
          <DisclosureTrigger>
            <CodeXml className="icon-sm text-[var(--accent-ink)]" aria-hidden="true" />
            <span>{t('View raw XDR & auth tree')}</span>
          </DisclosureTrigger>
          <DisclosureContent>
            <div className="grid gap-6">
              <div>
                <div className="line mb-2">
                  <label htmlFor="tx-xdr-input" className="section-heading">
                    <CodeXml className="icon-sm" aria-hidden="true" />
                    <span>{t('Transaction XDR')}</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <CopyButton value={tx} label="Copy XDR" />
                    <button
                      type="button"
                      className="copy"
                      aria-label="Clear XDR"
                      title="Clear XDR"
                      onClick={() => {
                        reset();
                        setTx('');
                      }}
                    >
                      <Trash2 className="icon-xs" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <textarea
                  id="tx-xdr-input"
                  className="code-textarea h-36"
                  placeholder="Paste base64 Stellar transaction XDR (Tx v0, v1, FeeBump, or SEP-43)"
                  value={tx}
                  spellCheck={false}
                  onChange={(e) => {
                    reset();
                    setTx(e.target.value);
                  }}
                />

                <div className="line mt-3">
                  <span className="text-[14px] text-[var(--muted)]">
                    Supports Tx v0, Tx v1, FeeBump, and SEP-43 payloads.
                  </span>
                  <button
                    type="button"
                    className="primary"
                    disabled={!tx.trim() || busy}
                    onClick={() => run(tx, network, true, revoked)}
                  >
                    <span>{t('Preview transaction')}</span>
                    <ArrowRight className="icon-sm btn-arrow" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {result && (
                <>
                  <div className="pt-5 border-t border-[var(--border)]">
                    <span className="section-heading mb-2">
                      <Braces className="icon-sm" aria-hidden="true" />
                      <span>{t('Raw arguments & source')}</span>
                    </span>

                    <div className="mt-2">
                      <div className="raw-row">
                        <span className="field-label">{t('Envelope')}</span>
                        <code className="field-value">{result.envelopeKind}</code>
                      </div>
                      {result.sourceAccount && (
                        <div className="raw-row">
                          <span className="field-label">{t('Source')}</span>
                          <code className="field-value">{result.sourceAccount}</code>
                        </div>
                      )}
                      {result.feeSourceAccount && (
                        <div className="raw-row">
                          <span className="field-label">{t('Fee source')}</span>
                          <code className="field-value">{result.feeSourceAccount}</code>
                        </div>
                      )}
                      {calls?.map((call, i) => (
                        <div key={i} className="mt-3">
                          {result.raw.operations[i]?.operationSource && (
                            <div className="raw-row">
                              <span className="field-label">{t('Op source')}</span>
                              <code className="field-value">
                                {result.raw.operations[i]?.effectiveSource}
                              </code>
                            </div>
                          )}
                          <div className="raw-row">
                            <span className="field-label">{t('Contract')}</span>
                            <code className="field-value">{call.contractId}</code>
                          </div>
                          <div className="raw-row">
                            <span className="field-label">{t('Function')}</span>
                            <code className="field-value">{call.functionName}</code>
                          </div>
                          <Args args={call.rawArgs} />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-5 border-t border-[var(--border)]">
                    <AuthTree
                      entries={result.authEntries}
                      title={t('Authorization tree')}
                      emptyLabel={t('No authorization entries')}
                    />
                  </div>
                </>
              )}
            </div>
          </DisclosureContent>
        </Disclosure>
          </SegmentedPanel>
        </div>
      </ScrollReveal>
    </div>
  );
}
