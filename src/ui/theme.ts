import { useCallback, useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

/** Read synchronously by theme-init before first paint, so it stays in localStorage. */
export const THEME_KEY = 'crumble.theme';
const LEGACY_THEME_KEY = 'cookie-snatcher-theme';

const listeners = new Set<() => void>();

export function readThemeChoice(): ThemeChoice {
  try {
    const value = localStorage.getItem(THEME_KEY) ?? localStorage.getItem(LEGACY_THEME_KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function applyThemeChoice(choice: ThemeChoice) {
  if (choice === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', choice);
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
    localStorage.removeItem(LEGACY_THEME_KEY);
  } catch {
    /* ignore */
  }
  applyThemeChoice(choice);
  listeners.forEach((listener) => listener());
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  media?.addEventListener?.('change', listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener?.('change', listener);
  };
}

const snapshot = () => `${readThemeChoice()}:${systemPrefersDark() ? 'dark' : 'light'}`;

export function useTheme() {
  const value = useSyncExternalStore(subscribe, snapshot, () => 'system:light');
  const [choice, system] = value.split(':') as [ThemeChoice, 'light' | 'dark'];
  const resolved = choice === 'system' ? system : choice;
  const toggle = useCallback(() => {
    const next = resolved === 'dark' ? 'light' : 'dark';
    // Choosing the OS's own theme returns to "follow system".
    setThemeChoice(next === system ? 'system' : next);
  }, [resolved, system]);
  return { choice, resolved, toggle, set: setThemeChoice };
}
