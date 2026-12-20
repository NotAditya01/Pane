'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../lib/cn';

export function CopyButton({
  value,
  label = 'Copy',
  variant = 'default',
}: {
  value: string;
  label?: string;
  variant?: 'default' | 'dark';
}) {
  const [status, setStatus] = useState('');
  const copied = status === 'Copied';

  return (
    <button
      type="button"
      className={cn('copy', variant === 'dark' && 'copy-dark')}
      data-copied={copied ? 'true' : undefined}
      title={label}
      aria-label={status || label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setStatus('Copied');
        } catch {
          setStatus('Copy failed');
        }
        setTimeout(() => setStatus(''), 1600);
      }}
    >
      {copied ? (
        <Check className="icon-xs" aria-hidden="true" />
      ) : (
        <Copy className="icon-xs" aria-hidden="true" />
      )}
      {status && <span aria-live="polite">{status}</span>}
    </button>
  );
}
