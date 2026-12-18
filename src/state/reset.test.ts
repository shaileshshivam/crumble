import { describe, expect, it } from 'vitest';
import { getCookieIdentityKey } from '../../app/cookie-data.js';
import { makeCookie } from '../test/fakes';
import { planReset, planSize } from './reset';
import { storagePinKey } from './selectors';

const session = makeCookie({ name: 'sid', domain: 'app.example.com', session: true });
const remember = makeCookie({
  name: 'remember',
  domain: '.example.com',
  session: false,
  expirationDate: 2e9
});
const other = makeCookie({ name: 'x', domain: 'other.com', session: true });
const embed = makeCookie({
  name: 'chip',
  domain: 'widget.test',
  partitionKey: { topLevelSite: 'https://example.com' }
});
const base = {
  site: 'example.com',
  origin: 'https://app.example.com',
  cookies: [session, remember, other, embed],
  localStorage: [
    { key: 'cart', value: '1' },
    { key: 'debug', value: 'on' }
  ],
  sessionStorage: [{ key: 'visit', value: '1' }],
  keepPinned: false,
  cookiePins: {},
  storagePins: {}
};

describe('reset presets', () => {
  it('fresh visit takes the site’s cookies and the page’s storage', () => {
    const plan = planReset({ ...base, preset: 'fresh' });
    expect(plan.cookies.map((c) => c.name)).toEqual(['sid', 'remember', 'chip']);
    expect(plan.localStorage.map((e) => e.key)).toEqual(['cart', 'debug']);
    expect(plan.sessionStorage).toHaveLength(1);
    expect(planSize(plan)).toBe(6);
  });

  it('log out takes only session cookies, by attribute', () => {
    const plan = planReset({ ...base, preset: 'logout' });
    expect(plan.cookies.map((c) => c.name)).toEqual(['sid']);
    expect(plan.localStorage).toEqual([]);
    expect(plan.sessionStorage).toEqual([]);
  });

  it('can keep pinned items', () => {
    const plan = planReset({
      ...base,
      preset: 'fresh',
      keepPinned: true,
      cookiePins: { [getCookieIdentityKey(remember)]: true },
      storagePins: { [storagePinKey('localStorage', base.origin, 'debug')]: true }
    });
    expect(plan.cookies.map((c) => c.name)).toEqual(['sid', 'chip']);
    expect(plan.localStorage.map((e) => e.key)).toEqual(['cart']);
    expect(plan.kept).toBe(2);
  });
});
