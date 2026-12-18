import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const graphite = read('design-system/graphite.css');
const sheets = ['src/ui/panel.css', 'src/components/value/value-viewer.css'];

describe('Graphite tokens', () => {
  it('stylesheets use tokens, not raw colours', () => {
    for (const sheet of sheets) {
      expect(read(sheet).match(/#[0-9a-fA-F]{3,8}\b/g), sheet).toBeNull();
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

  it('dark theme overrides every colour token', () => {
    const block = (selector: string) =>
      graphite.slice(graphite.indexOf(selector)).split('}')[0] ?? '';
    const light = [...block(':root {').matchAll(/(--g-[\w-]+)\s*:\s*(#|rgba|0 )/g)].map(
      (m) => m[1]
    );
    const dark = new Set(
      [...block(":root[data-theme='dark']").matchAll(/(--g-[\w-]+)\s*:/g)].map((m) => m[1])
    );
    expect(light.filter((token) => !dark.has(token))).toEqual([]);
  });
});
