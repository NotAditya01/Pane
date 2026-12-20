'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { PANE_TESTNET_REGISTRY_ID, stellarExpertContractUrl } from '../lib/display';
import { ThemeToggle } from './ThemeToggle';

const links = [
  ['Try it', '/preview'],
  ['Label builder', '/studio'],
  ['Verified contracts', '/registry'],
] as const;

export function Navbar() {
  const path = usePathname();

  return (
    <header className="site-header">
      <div className="bar">
        <Link href="/" className="brand" aria-label="Pane home">
          <svg
            width="22"
            height="22"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="brand-mark"
          >
            <rect
              x="2.25"
              y="2.25"
              width="23.5"
              height="23.5"
              rx="5.75"
              stroke="currentColor"
              strokeWidth="2.25"
            />
            <line x1="13" y1="3" x2="13" y2="25" stroke="currentColor" strokeWidth="2.1" />
            <line x1="13" y1="14" x2="25" y2="14" stroke="currentColor" strokeWidth="2.1" />
          </svg>
          <span>Pane</span>
        </Link>

        <nav aria-label="Primary">
          {links.map(([name, url]) => {
            const active = path === url || path.startsWith(`${url}/`);
            return (
              <Link key={url} href={url} aria-current={active ? 'page' : undefined}>
                {name}
              </Link>
            );
          })}
        </nav>

        <div className="bar-meta">
          <a
            href={stellarExpertContractUrl(PANE_TESTNET_REGISTRY_ID, 'testnet')}
            target="_blank"
            rel="noreferrer"
            className="testnet-pill"
            title={`Live Testnet registry: ${PANE_TESTNET_REGISTRY_ID}`}
          >
            <span className="status-dot" aria-hidden="true" />
            <span className="testnet-pill-full">Testnet live</span>
            <span className="testnet-pill-short">Testnet</span>
            <ExternalLink className="icon-xs" aria-hidden="true" />
          </a>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
