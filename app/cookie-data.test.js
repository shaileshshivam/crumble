import { describe, expect, it } from 'vitest';
import {
  buildCookieRemoveDetails,
  buildCookieSetDetails,
  formatSameSite,
  getCookieIdentityKey,
  isCookiePinned,
  isSameCookieIdentity,
  togglePinnedCookie,
  unpinCookie,
  deriveCookieUrl,
  filterCookiesForActiveView,
  getCookieStorageKey,
  groupCookiesByDomain,
  parseDateToUnixSeconds,
  sortCookiesByPinned
} from './cookie-data.js';

function makeCookie({ domain, name, value = '', path = '/', secure = false }) {
  return {
    domain,
    name,
    value,
    path,
    secure,
    httpOnly: false,
    sameSite: 'lax'
  };
}

describe('cookie-data', () => {
  it('builds stable cookie storage keys', () => {
    expect(getCookieStorageKey({ domain: '.example.com', name: 'sid' })).toBe('.example.com:sid');
  });

  it('sorts cookies by pinned status then domain then name without mutating source', () => {
    const source = [
      makeCookie({ domain: '.example.com', name: 'b' }),
      makeCookie({ domain: '.a.com', name: 'a' }),
      makeCookie({ domain: '.example.com', name: 'a' })
    ];

    const sorted = sortCookiesByPinned(source, { '.example.com:b': true });

    expect(sorted.map((cookie) => `${cookie.domain}:${cookie.name}`)).toEqual([
      '.example.com:b',
      '.a.com:a',
      '.example.com:a'
    ]);
    expect(source.map((cookie) => `${cookie.domain}:${cookie.name}`)).toEqual([
      '.example.com:b',
      '.a.com:a',
      '.example.com:a'
    ]);
  });

  it('filters current-view cookies using domain and name search', () => {
    const cookies = [
      makeCookie({ domain: '.example.com', name: 'session_token' }),
      makeCookie({ domain: '.other.com', name: 'session_token' }),
      makeCookie({ domain: '.example.com', name: 'prefs' })
    ];

    const filtered = filterCookiesForActiveView({
      cookies,
      activeTab: 'current',
      currentDomain: 'app.example.com',
      searchTerm: 'session'
    });

    expect(filtered.map((cookie) => cookie.name)).toEqual(['session_token']);
  });

  it('filters all-view cookies using name, value, and domain', () => {
    const cookies = [
      makeCookie({ domain: '.example.com', name: 'foo', value: 'abc-token' }),
      makeCookie({ domain: '.other.com', name: 'bar', value: 'zzz' })
    ];

    expect(
      filterCookiesForActiveView({
        cookies,
        activeTab: 'all',
        currentDomain: 'example.com',
        searchTerm: 'token'
      }).length
    ).toBe(1);

    expect(
      filterCookiesForActiveView({
        cookies,
        activeTab: 'all',
        currentDomain: 'example.com',
        searchTerm: 'other.com'
      }).length
    ).toBe(1);
  });

  it('groups cookies by domain', () => {
    const grouped = groupCookiesByDomain([
      makeCookie({ domain: '.example.com', name: 'a' }),
      makeCookie({ domain: '.example.com', name: 'b' }),
      makeCookie({ domain: '.other.com', name: 'c' })
    ]);

    expect(grouped['.example.com']).toHaveLength(2);
    expect(grouped['.other.com']).toHaveLength(1);
  });

  it('derives cookie URLs with protocol, domain, and path normalization', () => {
    expect(deriveCookieUrl({ domain: '.example.com', path: 'foo', secure: true })).toBe(
      'https://example.com/foo'
    );
    expect(() => deriveCookieUrl({ domain: 'http://example.com', path: '/' })).toThrow();
  });

  it('parses date strings to unix seconds', () => {
    expect(parseDateToUnixSeconds('')).toBeNull();
    expect(parseDateToUnixSeconds('not-a-date')).toBe('invalid');

    const ts = parseDateToUnixSeconds('2026-01-01T00:00');
    expect(typeof ts).toBe('number');
  });
});

describe('cookie identity, pins and chrome.cookies details', () => {
  const base = {
    name: 'sid',
    value: 'v',
    domain: '.example.com',
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    storeId: '0'
  };

  it('distinguishes cookies that differ only by path, store or partition', () => {
    const keys = new Set([
      getCookieIdentityKey(base),
      getCookieIdentityKey({ ...base, path: '/api' }),
      getCookieIdentityKey({ ...base, storeId: '1' }),
      getCookieIdentityKey({ ...base, partitionKey: { topLevelSite: 'https://a.test' } })
    ]);
    expect(keys.size).toBe(4);
    expect(isSameCookieIdentity(base, { ...base, value: 'other' })).toBe(true);
  });

  it('pins by full identity and still honours legacy domain:name pins', () => {
    const pins = togglePinnedCookie({}, base);
    expect(isCookiePinned(pins, base)).toBe(true);
    expect(isCookiePinned(pins, { ...base, path: '/api' })).toBe(false);

    const legacy = { '.example.com:sid': true };
    expect(isCookiePinned(legacy, base)).toBe(true);
    const unpinned = togglePinnedCookie(legacy, base);
    expect(isCookiePinned(unpinned, base)).toBe(false);
    expect(unpinCookie(pins, base)).toEqual({});
  });

  it('omits domain for host-only cookies so they are not widened to subdomains', () => {
    const details = buildCookieSetDetails({ ...base, domain: 'app.example.com', hostOnly: true });
    expect('domain' in details).toBe(false);
    expect(details.url).toBe('https://app.example.com/');
  });

  it('keeps a leading-dot domain for domain cookies', () => {
    const details = buildCookieSetDetails({ ...base, domain: 'example.com', hostOnly: false });
    expect(details.domain).toBe('.example.com');
  });

  it('preserves partition key and forces Secure for partitioned cookies', () => {
    const details = buildCookieSetDetails({
      ...base,
      secure: false,
      hostOnly: true,
      domain: 'w.test',
      partitionKey: { topLevelSite: 'https://s.test' }
    });
    expect(details.partitionKey).toEqual({ topLevelSite: 'https://s.test' });
    expect(details.secure).toBe(true);
    expect(details.url).toBe('https://w.test/');
  });

  it('drops past expirations and maps unknown sameSite to unspecified', () => {
    const details = buildCookieSetDetails(
      { ...base, expirationDate: 100, sameSite: 'weird' },
      { nowMs: 1700000000000 }
    );
    expect(details.expirationDate).toBeUndefined();
    expect(details.sameSite).toBe('unspecified');
  });

  it('builds remove details with store and partition', () => {
    const details = buildCookieRemoveDetails({
      ...base,
      partitionKey: { topLevelSite: 'https://s.test' }
    });
    expect(details).toEqual({
      url: 'https://example.com/',
      name: 'sid',
      storeId: '0',
      partitionKey: { topLevelSite: 'https://s.test' }
    });
  });

  it('formats SameSite values including unspecified', () => {
    expect(formatSameSite('no_restriction')).toBe('None');
    expect(formatSameSite('unspecified')).toBe('Unspecified');
    expect(formatSameSite(undefined)).toBe('Unspecified');
  });

  it('searches the same fields (name, value, domain, path) in both views', () => {
    const cookies = [
      { ...base, name: 'a', value: 'needle', domain: 'example.com', hostOnly: true },
      { ...base, name: 'b', path: '/needle', domain: 'example.com', hostOnly: true },
      { ...base, name: 'c', domain: 'example.com', hostOnly: true }
    ];
    for (const activeTab of ['current', 'all']) {
      const result = filterCookiesForActiveView({
        cookies,
        activeTab,
        currentDomain: 'example.com',
        searchTerm: 'NEEDLE'
      });
      expect(result.map((cookie) => cookie.name)).toEqual(['a', 'b']);
    }
  });
});
