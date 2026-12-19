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
  getCookieStorageKey
} from './cookie-data.js';

describe('cookie-data', () => {
  it('builds stable cookie storage keys', () => {
    expect(getCookieStorageKey({ domain: '.example.com', name: 'sid' })).toBe('.example.com:sid');
  });

  it('derives cookie URLs with protocol, domain, and path normalization', () => {
    expect(deriveCookieUrl({ domain: '.example.com', path: 'foo', secure: true })).toBe(
      'https://example.com/foo'
    );
    expect(() => deriveCookieUrl({ domain: 'http://example.com', path: '/' })).toThrow();
  });
});

describe('cookie identity, pins and chrome.cookies details', () => {
  it('writes and removes a first-party localhost partition over http', () => {
    const cookie = {
      name: 'chip',
      value: 'v',
      domain: 'localhost',
      hostOnly: true,
      path: '/',
      secure: true,
      partitionKey: { topLevelSite: 'http://localhost', hasCrossSiteAncestor: false }
    };
    expect(buildCookieSetDetails(cookie)).toMatchObject({ url: 'http://localhost/', secure: true });
    expect(buildCookieRemoveDetails(cookie).url).toBe('http://localhost/');
    // A cross-site partition, or an https one, keeps https.
    const crossSite = {
      ...cookie,
      partitionKey: { topLevelSite: 'http://localhost', hasCrossSiteAncestor: true }
    };
    expect(buildCookieSetDetails(crossSite).url).toBe('https://localhost/');
    const https = {
      ...cookie,
      partitionKey: { topLevelSite: 'https://top.com', hasCrossSiteAncestor: false }
    };
    expect(buildCookieSetDetails(https).url).toBe('https://localhost/');
  });

  it('tells apart partitioned cookies that differ only in the cross-site flag', () => {
    const base = { name: 'chip', domain: 'localhost', path: '/', storeId: '0' };
    const plainKey = getCookieIdentityKey({
      ...base,
      partitionKey: { topLevelSite: 'http://localhost' }
    });
    const firstParty = getCookieIdentityKey({
      ...base,
      partitionKey: { topLevelSite: 'http://localhost', hasCrossSiteAncestor: false }
    });
    const crossSite = getCookieIdentityKey({
      ...base,
      partitionKey: { topLevelSite: 'http://localhost', hasCrossSiteAncestor: true }
    });
    // Unchanged for everything but cross-site partitions (saved pins keep working).
    expect(firstParty).toBe(plainKey);
    expect(crossSite).not.toBe(firstParty);
  });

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
      getCookieIdentityKey({
        ...base,
        partitionKey: { topLevelSite: 'https://a.test' }
      })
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
    const details = buildCookieSetDetails({
      ...base,
      domain: 'app.example.com',
      hostOnly: true
    });
    expect('domain' in details).toBe(false);
    expect(details.url).toBe('https://app.example.com/');
  });

  it('keeps a leading-dot domain for domain cookies', () => {
    const details = buildCookieSetDetails({
      ...base,
      domain: 'example.com',
      hostOnly: false
    });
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
});
