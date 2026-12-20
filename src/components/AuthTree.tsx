'use client';

import { GitFork } from 'lucide-react';
import type { DescribedAuthEntry, DescribedAuthNode, DecodedRawArg } from '../lib/pane-core';

export function Args({ args }: { args: DecodedRawArg[] }) {
  return (
    <div className="mt-2">
      {args.map((a) => (
        <div className="raw-row" key={a.index}>
          <span className="field-label mono">
            [{a.index}] {a.scValType.replace(/^scv/, '')}
          </span>
          <code className="field-value">{a.rawValue}</code>
        </div>
      ))}
    </div>
  );
}

function Node({ node }: { node: DescribedAuthNode }) {
  const call = node.invocation;
  return (
    <div className="auth-branch">
      <div className="font-semibold text-[var(--ink)] text-sm">
        {call.functionName}() · {call.mode === 'raw_fallback' ? 'Unlabeled action' : call.intent}
      </div>
      <code className="block text-sm text-[var(--muted)] mt-1 break-all">
        {call.contractId}
      </code>
      {call.fallbackReason && <p className="mt-1 text-sm">{call.fallbackReason}</p>}
      <Args args={call.rawArgs} />
      {node.subInvocations.map((child, i) => (
        <Node key={i} node={child} />
      ))}
    </div>
  );
}

function formatCredentialsKind(kind: DescribedAuthEntry['credentialsKind']): string {
  switch (kind) {
    case 'SOROBAN_CREDENTIALS_SOURCE_ACCOUNT':
      return 'Source account signer';
    case 'SOROBAN_CREDENTIALS_ADDRESS':
      return 'Signed address';
    case 'SOROBAN_CREDENTIALS_ADDRESS_V2':
      return 'Signed address (v2)';
    case 'SOROBAN_CREDENTIALS_ADDRESS_WITH_DELEGATES':
      return 'Delegated address signer';
    default:
      return 'Unknown signer';
  }
}

export function AuthTree({
  entries,
  title,
  emptyLabel = 'No authorization entries',
}: {
  entries: DescribedAuthEntry[];
  title: string;
  emptyLabel?: string;
}) {
  return (
    <div>
      <div className="line mb-2">
        <span className="section-heading">
          <GitFork className="icon-sm" aria-hidden="true" />
          <span>{title}</span>
        </span>
        <span className="status-pill tone-muted tabular-nums">{entries.length}</span>
      </div>

      {entries.length === 0 ? (
        <p>{emptyLabel}</p>
      ) : (
        entries.map((entry, i) => (
          <div key={`${entry.credentialsKind}-${entry.authorizer ?? i}-${i}`} className="auth-entry">
            <div className="line">
              <span className="text-sm font-medium text-[var(--ink)]" title={entry.credentialsKind}>
                {formatCredentialsKind(entry.credentialsKind)}
              </span>
              {entry.signatureExpirationLedger !== undefined && (
                <span className="text-sm text-[var(--muted)] tabular-nums">
                  Expires at ledger {entry.signatureExpirationLedger}
                </span>
              )}
            </div>
            {entry.authorizer && (
              <code className="block text-sm text-[var(--muted)] mt-1 break-all">
                {entry.authorizer}
              </code>
            )}
            <Node node={entry.root} />
          </div>
        ))
      )}
    </div>
  );
}
