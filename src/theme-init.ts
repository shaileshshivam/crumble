// Applies the saved theme before first paint (external file: extension CSP
// forbids inline scripts). Keep in sync with src/ui/theme.ts.
try {
  const t = localStorage.getItem('crumble.theme') ?? localStorage.getItem('cookie-snatcher-theme');
  if (t === 'dark' || t === 'light') {
    document.documentElement.setAttribute('data-theme', t);
  }
} catch {
  /* ignore */
}
