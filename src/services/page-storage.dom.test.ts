// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { pageStorageOperation } from './page-storage';

// The function Chrome injects into pages, run against jsdom's real Web Storage.
describe('injected page storage operation', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('reads, writes, removes and clears each area', () => {
    localStorage.setItem('a', '1');
    sessionStorage.setItem('s', 'x');
    expect(pageStorageOperation({ op: 'read', area: 'localStorage' })).toEqual({
      ok: true,
      origin: location.origin,
      entries: [{ key: 'a', value: '1' }]
    });
    expect(
      pageStorageOperation({ op: 'set', area: 'sessionStorage', key: 'k', value: 'v' }).ok
    ).toBe(true);
    expect(sessionStorage.getItem('k')).toBe('v');
    pageStorageOperation({ op: 'remove', area: 'sessionStorage', key: 's' });
    expect(sessionStorage.getItem('s')).toBeNull();
    pageStorageOperation({ op: 'clear', area: 'localStorage' });
    expect(localStorage.length).toBe(0);
  });

  it('reports storage errors instead of throwing (e.g. quota)', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    try {
      expect(
        pageStorageOperation({ op: 'set', area: 'localStorage', key: 'k', value: 'v' })
      ).toEqual({
        ok: false,
        origin: location.origin,
        error: 'Quota exceeded'
      });
    } finally {
      Storage.prototype.setItem = original;
    }
  });

  it('is self-contained so it can be serialized for injection', () => {
    const source = pageStorageOperation.toString();
    // Must not reference module scope (imports, helpers) once serialized.
    expect(source).not.toMatch(/__vite|import\(|require\(/);
    expect(() => new Function(`return (${source})`)()).not.toThrow();
  });
});
