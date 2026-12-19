/**
 * Budgets for the work done on every keystroke or change event, with far
 * more data than a real profile usually has (5,000 cookies over 250 sites,
 * 2,000 storage keys). Budgets are generous for slow CI machines; they
 * catch accidental quadratic work, not small regressions.
 */
import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import { createInitialState, type AppState } from './app-state';
import { appendTimeline, timelineEntries, type TimelineEntry } from './timeline';
import {
  selectCookieGroups,
  selectFilterCounts,
  selectVisibleCookies,
  selectVisibleStorage
} from './selectors';
import { parseQuery } from './query';
import { siteSizes } from './sizes';
import { compareSnapshots, type Snapshot } from './recording';
import { getCookieIdentityKey } from '../../app/cookie-data.js';
import type { Cookie } from '../services/cookies';

const COOKIES = 5000;
const jwt =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSIsInJvbGUiOiJhZG1pbiJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ';

function bigJar(): Cookie[] {
  return Array.from({ length: COOKIES }, (_, i) =>
    makeCookie({
      name: `cookie_${i}`,
      domain: `${i % 3 === 0 ? '.' : ''}site${i % 250}.example${i % 7}.com`,
      value:
        i % 10 === 0 ? jwt : i % 5 === 0 ? JSON.stringify({ n: i, tags: ['a', 'b'] }) : `v${i}`,
      session: i % 2 === 0,
      secure: i % 4 !== 0,
      httpOnly: i % 6 === 0,
      ...(i % 2 ? { expirationDate: 2_000_000_000 + i } : {})
    })
  );
}

function state(patch: Partial<AppState>): AppState {
  const base = createInitialState();
  return {
    ...base,
    tab: {
      ...base.tab,
      id: 1,
      url: 'https://site1.example1.com/',
      domain: 'site1.example1.com',
      origin: 'https://site1.example1.com',
      isWebPage: true
    },
    ...patch
  };
}

function time(fn: () => unknown, runs = 5): number {
  fn(); // warm up (decoder caches, JIT)
  const start = performance.now();
  for (let i = 0; i < runs; i += 1) fn();
  return (performance.now() - start) / runs;
}

describe('performance budgets', () => {
  const cookies = bigJar();

  it('list, groups and filter counts for 5,000 cookies', () => {
    // New state objects each run so memoized selectors really recompute.
    const ms = time(() => {
      const s = state({ cookies: [...cookies], siteMode: 'all' });
      selectVisibleCookies(s);
      selectCookieGroups(s);
      selectFilterCounts(s);
    });
    expect(ms).toBeLessThan(250);
  });

  it('a power-search keystroke over 5,000 cookies', () => {
    const queries = [
      'site:example3',
      'type:jwt is:secure',
      'name:cookie_1* -is:session',
      'expires:<30d size:>20'
    ];
    for (const search of queries) {
      const ms = time(() => selectVisibleCookies(state({ cookies, siteMode: 'all', search })));
      expect(ms, search).toBeLessThan(150);
    }
    expect(
      time(() => parseQuery('site:a name:b* -value:c type:json size:>1kb expires:<1d'), 50)
    ).toBeLessThan(1);
  });

  it('storage list of 2,000 keys with search', () => {
    const entries = Array.from({ length: 2000 }, (_, i) => ({
      key: `key_${i}`,
      value: `{"i":${i}}`
    }));
    const ms = time(() =>
      selectVisibleStorage(
        state({
          scope: 'localStorage',
          search: 'type:json name:key_1*',
          storage: {
            area: 'localStorage',
            origin: 'https://a.test',
            entries: [...entries],
            frames: [],
            status: 'ready',
            error: null
          }
        })
      )
    );
    expect(ms).toBeLessThan(100);
  });

  it('a burst of 1,000 change events into a full Activity log', () => {
    const changes = cookies.slice(0, 1000).map((cookie) => ({
      cookie: { ...cookie, value: 'x' },
      removed: false,
      cause: 'explicit' as const
    }));
    const before = new Map(cookies.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
    let timeline: TimelineEntry[] = [];
    const ms = time(() => {
      const entries = timelineEntries(changes, before, 1, 1, () => false);
      timeline = appendTimeline(timeline, entries, 2000);
    });
    expect(ms).toBeLessThan(100);
    expect(timeline.length).toBeLessThanOrEqual(2000);
  });

  it('sizes and recording compare over 5,000 cookies', () => {
    expect(time(() => siteSizes(cookies))).toBeLessThan(100);
    const snap = (c: Cookie[]): Snapshot => ({
      at: 0,
      site: 'example1.com',
      tabId: 1,
      origin: 'https://a.test',
      cookies: c,
      localStorage: [],
      sessionStorage: []
    });
    const after = cookies.map((c, i) => (i % 3 ? c : { ...c, value: 'changed' }));
    expect(time(() => compareSnapshots(snap(cookies), snap(after)))).toBeLessThan(150);
  });
});
