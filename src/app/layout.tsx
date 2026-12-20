import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import './globals.css';
import { Navbar } from '../components/Navbar';
import {
  PANE_TESTNET_REGISTRY_ID,
  shortContractId,
  stellarExpertContractUrl,
} from '../lib/display';

const plexSans = IBM_Plex_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-sans',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-mono',
  display: 'swap',
});

const themeInitScript = `(() => {
  try {
    const stored = window.localStorage.getItem('pane-theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = stored === 'dark' || stored === 'light' ? stored : (prefersDark ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {}
})();`;

export const metadata = {
  title: 'Pane · Clear signing for Stellar transactions',
  description:
    'Turn unreadable Stellar contract data into plain English, verify labels on Testnet, and catch risky permissions before signing.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Navbar />
        <main id="main">{children}</main>
        <footer className="site-footer">
          <div className="footer-inner">
            <span>Contract Display Descriptors draft (SEP: To Be Assigned)</span>
            <a
              className="footer-link"
              href={stellarExpertContractUrl(PANE_TESTNET_REGISTRY_ID, 'testnet')}
              target="_blank"
              rel="noreferrer"
            >
              Testnet registry ·{' '}
              <span className="mono">{shortContractId(PANE_TESTNET_REGISTRY_ID)}</span>
            </a>
          </div>
        </footer>
      </body>
    </html>
  );
}
