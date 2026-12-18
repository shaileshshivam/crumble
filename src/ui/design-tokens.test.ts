import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const graphite = read('design-system/graphite.css');
const sheets = ['src/ui/panel.css', 'src/components/value/value-viewer.css'];

type Oklch = [l: number, c: number, h: number];

/** Every `--g-x: light-dark(oklch(...), oklch(...))` token as [light, dark]. */
const pairs = new Map<string, [Oklch, Oklch]>(
  [
    ...graphite.matchAll(
      /(--g-[\w-]+):\s*light-dark\(\s*oklch\(([^)]+)\),\s*oklch\(([^)]+)\)\s*\)/g
    )
  ].map((m) => {
    const parse = (text: string) => text.split('/')[0]!.trim().split(/\s+/).map(Number) as Oklch;
    return [m[1]!, [parse(m[2]!), parse(m[3]!)]];
  })
);

/** OKLCH → relative luminance (WCAG), via OKLab and linear sRGB. */
function luminance([l, c, h]: Oklch): number {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const r = clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S);
  const g = clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S);
  const bl = clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(fg: Oklch, bg: Oklch): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('Graphite tokens', () => {
  it('stylesheets use tokens, not raw colours', () => {
    for (const sheet of sheets) {
      expect(read(sheet).match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/g), sheet).toBeNull();
    }
  });

  it('every token a stylesheet uses is defined', () => {
    const defined = new Set([...graphite.matchAll(/(--g-[\w-]+)\s*:/g)].map((m) => m[1]));
    for (const sheet of sheets) {
      const used = new Set([...read(sheet).matchAll(/var\((--g-[\w-]+)/g)].map((m) => m[1]));
      const missing = [...used].filter((token) => !defined.has(token));
      expect(missing, sheet).toEqual([]);
    }
  });

  it('every colour token has a light and a dark value', () => {
    const colourTokens = [...graphite.matchAll(/(--g-[\w-]+):\s*[^;]*oklch\(/g)].map((m) => m[1]);
    expect(colourTokens.length).toBeGreaterThan(30);
    expect(colourTokens.filter((token) => !pairs.has(token!))).toEqual([]);
  });

  // Text on the surfaces it actually appears on.
  const TEXT_PAIRS: Array<[fg: string, bg: string]> = [
    ['--g-text', '--g-bg'],
    ['--g-text', '--g-raised'],
    ['--g-text-sub', '--g-bg'],
    ['--g-text-sub', '--g-sunken'],
    ['--g-text-sub', '--g-tag-bg'],
    ['--g-text-faint', '--g-bg'],
    ['--g-text-faint', '--g-sunken'],
    ['--g-accent-text', '--g-bg'],
    ['--g-accent-text', '--g-hover'],
    ['--g-ink-text', '--g-ink'],
    ['--g-danger-text', '--g-danger'],
    ['--g-good', '--g-good-bg'],
    ['--g-warn-text', '--g-warn-bg'],
    ['--g-toast-text', '--g-toast-bg'],
    ['--g-toast-good', '--g-toast-bg'],
    ['--g-syn-key', '--g-sunken'],
    ['--g-syn-string', '--g-sunken'],
    ['--g-syn-number', '--g-sunken'],
    ['--g-syn-bool', '--g-sunken'],
    ['--g-syn-null', '--g-sunken']
  ];

  it.each(['light', 'dark'] as const)('text meets WCAG AA in %s', (theme) => {
    const index = theme === 'light' ? 0 : 1;
    const failing = TEXT_PAIRS.flatMap(([fg, bg]) => {
      const ratio = contrast(pairs.get(fg)![index], pairs.get(bg)![index]);
      return ratio < 4.5 ? [`${fg} on ${bg}: ${ratio.toFixed(2)}`] : [];
    });
    expect(failing).toEqual([]);
  });

  it.each(['light', 'dark'] as const)('focus ring and accent are visible in %s', (theme) => {
    const index = theme === 'light' ? 0 : 1;
    // Non-text UI needs 3:1 (WCAG 1.4.11).
    expect(contrast(pairs.get('--g-accent')![index], pairs.get('--g-bg')![index])).toBeGreaterThan(
      3
    );
  });
});
