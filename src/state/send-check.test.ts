import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import {
  checkRequest,
  domainMatches,
  explainRule,
  isSecureContextUrl,
  pathMatches,
  siteOf,
  type RequestKind
} from './send-check';

const NOW = 1_800_000_000_000;
const jar = [
  makeCookie({ name: 'root', domain: '.example.com', hostOnly: false, path: '/', sameSite: 'lax' }),
  makeCookie({ name: 'host', domain: 'example.com', hostOnly: true, path: '/' }),
  makeCookie({ name: 'admin', domain: '.example.com', hostOnly: false, path: '/admin' }),
  makeCookie({ name: 'sec', domain: '.example.com', hostOnly: false, secure: true }),
  makeCookie({ name: 'strict', domain: '.example.com', hostOnly: false, sameSite: 'strict' }),
  makeCookie({ name: 'unset', domain: '.example.com', hostOnly: false, sameSite: 'unspecified' }),
  makeCookie({
    name: 'none',
    domain: '.example.com',
    hostOnly: false,
    secure: true,
    sameSite: 'no_restriction'
  }),
  makeCookie({
    name: 'chip',
    domain: '.example.com',
    hostOnly: false,
    secure: true,
    sameSite: 'no_restriction',
    partitionKey: { topLevelSite: 'https://news.test' }
  }),
  makeCookie({
    name: 'old',
    domain: '.example.com',
    hostOnly: false,
    session: false,
    expirationDate: NOW / 1000 - 10
  }),
  makeCookie({ name: 'other', domain: 'other.com' })
];

const names = (url: string, kind: RequestKind = 'same-site', topLevelUrl?: string) => {
  const result = checkRequest(jar, { url, kind, ...(topLevelUrl ? { topLevelUrl } : {}) }, NOW);
  return {
    sent: result.sent.map((v) => v.cookie.name).sort(),
    blocked: Object.fromEntries(result.notSent.map((v) => [v.cookie.name, v.blocked])),
    result
  };
};

describe('will this cookie be sent', () => {
  it('matches hosts, paths and Secure like the browser', () => {
    expect(pathMatches('/admin', '/admin')).toBe(true);
    expect(pathMatches('/admin', '/admin/users')).toBe(true);
    expect(pathMatches('/admin', '/administrator')).toBe(false);
    expect(pathMatches('/admin/', '/admin/x')).toBe(true);
    const host = makeCookie({ name: 'h', domain: 'example.com', hostOnly: true });
    expect(domainMatches(host, 'www.example.com')).toBe('host-only');
    expect(domainMatches(host, 'example.org')).toBe('domain');
    expect(isSecureContextUrl(new URL('http://localhost:3000'))).toBe(true);
    expect(isSecureContextUrl(new URL('http://app.localhost'))).toBe(true);
    expect(isSecureContextUrl(new URL('http://example.com'))).toBe(false);
    expect(siteOf(new URL('http://a.b.example.co.uk/x'))).toBe('http://example.co.uk');
  });

  it('explains a same-site HTTPS request', () => {
    const { sent, blocked, result } = names('https://www.example.com/');
    expect(sent).toEqual(['none', 'root', 'sec', 'strict', 'unset']);
    expect(blocked).toEqual({
      admin: ['path'],
      chip: ['partition'],
      host: ['host-only'],
      old: ['expired']
    });
    expect(result.notSent.some((v) => v.cookie.name === 'other')).toBe(false);
  });

  it('puts longer paths first in the header and drops Secure on http', () => {
    const { sent, blocked, result } = names('http://example.com/admin/users');
    expect(sent).toEqual(['admin', 'host', 'root', 'strict', 'unset']);
    expect(blocked.sec).toEqual(['secure']);
    expect(result.header.split('; ')[0]).toMatch(/^admin=/);
  });

  it('applies SameSite to links and embeds from other sites', () => {
    const link = names('https://example.com/', 'cross-site-navigation');
    expect(link.blocked.strict).toEqual(['samesite-strict']);
    expect(link.sent).toContain('unset');

    const embed = names('https://example.com/', 'cross-site-embed', 'https://news.test/story');
    expect(embed.sent).toEqual(['chip', 'none']);
    expect(embed.blocked.unset).toEqual(['samesite-lax']);
    expect(embed.blocked.root).toEqual(['samesite-lax']);
    const none = embed.result.sent.find((v) => v.cookie.name === 'none');
    const chip = embed.result.sent.find((v) => v.cookie.name === 'chip');
    expect(none?.needsThirdPartyCookies).toBe(true);
    expect(chip?.needsThirdPartyCookies).toBe(false);
  });

  it('reports unusable input and names each rule', () => {
    expect(checkRequest(jar, { url: 'ftp://x', kind: 'same-site' }, NOW).error).toBeTruthy();
    expect(checkRequest(jar, { url: 'example.com', kind: 'cross-site-embed' }, NOW).error).toMatch(
      /embeds/
    );
    // A bare host is read as https.
    expect(names('example.com').result.target?.url.protocol).toBe('https:');
    const url = new URL('http://example.com/x');
    const unset = jar.find((c) => c.name === 'unset')!;
    expect(explainRule('samesite-lax', unset, url)).toMatch(/No SameSite, so Lax/);
    expect(explainRule('path', jar[2]!, url)).toBe('Path /admin doesn’t match /x');
  });
});
