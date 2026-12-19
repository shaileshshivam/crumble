import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import {
  compareSnapshots,
  diffStorage,
  filterCookieDiff,
  recordingToJson,
  resultCount,
  type Snapshot
} from './recording';

const snap = (over: Partial<Snapshot>): Snapshot => ({
  at: 0,
  site: 'a.com',
  tabId: 1,
  origin: 'https://a.com',
  cookies: [],
  localStorage: [],
  sessionStorage: [],
  ...over
});

describe('recording', () => {
  it('diffs cookies and storage between snapshots', () => {
    const keep = makeCookie({ name: 'keep', domain: 'a.com', value: '1' });
    const edit = makeCookie({ name: 'edit', domain: 'a.com', value: 'old' });
    const gone = makeCookie({ name: 'gone', domain: 'a.com' });
    const added = makeCookie({ name: 'new', domain: 'b.com' });
    const result = compareSnapshots(
      snap({
        cookies: [keep, edit, gone],
        localStorage: [
          { key: 'x', value: '1' },
          { key: 'y', value: '1' }
        ]
      }),
      snap({
        at: 5000,
        cookies: [keep, { ...edit, value: 'new' }, added],
        localStorage: [
          { key: 'x', value: '2' },
          { key: 'z', value: '1' }
        ]
      })
    );
    expect(result.cookies.added.map((c) => c.name)).toEqual(['new']);
    expect(result.cookies.removed.map((c) => c.name)).toEqual(['gone']);
    expect(result.cookies.changed).toMatchObject([
      { before: { value: 'old' }, after: { value: 'new' }, fields: ['value'] }
    ]);
    expect(result.localStorage).toEqual({
      added: [{ key: 'z', value: '1' }],
      removed: [{ key: 'y', value: '1' }],
      changed: [{ key: 'x', before: '1', after: '2' }]
    });
    expect(result.sessionStorage).toEqual({ added: [], removed: [], changed: [] });
    expect(resultCount(result)).toBe(6);

    const siteOnly = filterCookieDiff(result.cookies, (c) => c.domain === 'a.com');
    expect(siteOnly.added).toEqual([]);
    const json = recordingToJson(result, siteOnly);
    expect(json.cookies.changed[0]).toMatchObject({ name: 'edit', previousValue: 'old' });
    expect(json.localStorage?.changed).toHaveLength(1);
  });

  it('skips storage when the page moved to another origin or tab', () => {
    const moved = compareSnapshots(snap({}), snap({ origin: 'https://login.b.com' }));
    expect(moved.localStorage).toBeNull();
    expect(compareSnapshots(snap({ origin: '' }), snap({ origin: '' })).sessionStorage).toBeNull();
    expect(compareSnapshots(snap({}), snap({ tabId: 2 })).localStorage).toBeNull();
  });

  it('sees no change for identical storage', () => {
    const same = [{ key: 'a', value: '1' }];
    expect(diffStorage(same, same)).toEqual({ added: [], removed: [], changed: [] });
  });
});
