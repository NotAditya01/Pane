'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark';

function readTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(readTheme());
    setMounted(true);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = (event: MediaQueryListEvent) => {
      try {
        const stored = window.localStorage.getItem('pane-theme');
        if (stored === 'light' || stored === 'dark') return;
      } catch {
        // Ignore storage errors
      }
      const next: Theme = event.matches ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', next === 'dark');
      document.documentElement.setAttribute('data-theme', next);
      setTheme(next);
    };
    media.addEventListener('change', onSystemChange);
    return () => media.removeEventListener('change', onSystemChange);
  }, []);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    document.documentElement.setAttribute('data-theme', next);
    try {
      window.localStorage.setItem('pane-theme', next);
    } catch {
      // Ignore storage errors
    }
    setTheme(next);
  }

  const nextLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggleTheme}
      aria-label={mounted ? nextLabel : 'Toggle color theme'}
      title={mounted ? nextLabel : 'Toggle color theme'}
    >
      {mounted && theme === 'dark' ? (
        <Sun className="theme-toggle-icon" aria-hidden="true" />
      ) : (
        <Moon className="theme-toggle-icon" aria-hidden="true" />
      )}
    </button>
  );
}
