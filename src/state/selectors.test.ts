import { describe, expect, it } from 'vitest';
import { getCookieIdentityKey } from '../../app/cookie-data.js';
import { makeCookie } from '../test/fakes';
import { createInitialState, type AppState } from './app-state';
import { selectCookieGroups, selectSiteCount, siteOfCookie } from './selectors';

function state(patch: Partial<AppState>): AppState {
  const base = createInitialState();
  return {
    ...base,
    siteMode: 'all',
    tab: { ...base.tab, domain: 'app.github.com', url: 'https://app.github.com/', isWebPage: true },
    ...patch
  };
}

const cookies = [
  makeCookie({ name: 'z', domain: 'zeta.io', secure: true }),
  makeCookie({ name: 'b', domain: '.github.com', secure: true }),
  makeCookie({ name: 'a', domain: 'api.github.com', secure: true }),
  makeCookie({ name: 'nid', domain: '.google.com', secure: true }),
  makeCookie({ name: 'sid', domain: 'accounts.google.com', secure: false }),
  makeCookie({ name: 'x', domain: 'shop.co.uk', secure: true }),
  makeCookie({ name: 'dev', domain: 'localhost', secure: false })
];

describe('site groups', () => {
  it('groups by registrable domain', () => {
    expect(siteOfCookie({ domain: '.api.github.com' })).toBe('github.com');
    expect(siteOfCookie({ domain: 'a.shop.co.uk' })).toBe('shop.co.uk');
    expect(siteOfCookie({ domain: 'localhost' })).toBe('localhost');
  });

  it('puts the current site first, then A–Z, with name order inside a site', () => {
    const groups = selectCookieGroups(state({ cookies }));
    expect(groups.map((g) => g.site)).toEqual([
      'github.com',
      'google.com',
      'localhost',
      'shop.co.uk',
      'zeta.io'
    ]);
    expect(groups[0]).toMatchObject({ current: true, total: 2 });
    expect(groups[0]!.cookies.map((c) => c.name)).toEqual(['a', 'b']);
    expect(selectSiteCount(state({ cookies }))).toBe(5);
  });

  it('sorts by most cookies on request, current site still first', () => {
    const groups = selectCookieGroups(
      state({ cookies, settings: { ...createInitialState().settings, siteSort: 'count' } })
    );
    expect(groups.map((g) => g.site).slice(0, 2)).toEqual(['github.com', 'google.com']);
  });

  it('counts visible cookies and warnings against the site total', () => {
    const groups = selectCookieGroups(state({ cookies, search: 'sid' }));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ site: 'google.com', total: 2, warnings: 1 });
    expect(groups[0]!.cookies).toHaveLength(1);
    // localhost isn't public, so its non-Secure cookie has no warning.
    const local = selectCookieGroups(state({ cookies, search: 'dev' }))[0];
    expect(local).toMatchObject({ site: 'localhost', warnings: 0 });
  });

  it('keeps pinned cookies first within their site', () => {
    const pinned = cookies[1]!;
    const groups = selectCookieGroups(
      state({ cookies, cookiePins: { [getCookieIdentityKey(pinned)]: true } })
    );
    expect(groups[0]!.cookies.map((c) => c.name)).toEqual(['b', 'a']);
  });
});
