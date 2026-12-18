import { describe, expect, it } from 'vitest';
import { evaluateCookiePolicies, isPublicHost } from './policy-checks.js';

function makeCookie(overrides = {}) {
  return /** @type {chrome.cookies.Cookie} */ ({
    name: 'session',
    value: 'abc',
    domain: '.example.com',
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    storeId: '0',
    session: true,
    ...overrides
  });
}

const codes = (overrides) => evaluateCookiePolicies(makeCookie(overrides)).map((w) => w.code);

describe('policy-checks', () => {
  it('passes a Secure cookie', () => {
    expect(codes({})).toEqual([]);
  });

  it('flags a non-Secure cookie only on public sites', () => {
    expect(codes({ secure: false, domain: 'shop.co.uk' })).toEqual(['secure-missing']);
    for (const domain of [
      'localhost',
      'app.localhost',
      '127.0.0.1',
      '[::1]',
      'intranet',
      'api.test',
      'printer.local',
      'svc.internal',
      'nas.home.arpa'
    ]) {
      expect(codes({ secure: false, domain }), domain).toEqual([]);
    }
  });

  it('does not guess from names or flag browser defaults', () => {
    // A name that looks like a token, readable by scripts, no SameSite: all legitimate.
    expect(codes({ name: 'authToken', httpOnly: false, sameSite: 'unspecified' })).toEqual([]);
  });

  it('flags SameSite=None without Secure everywhere, because browsers reject it', () => {
    expect(codes({ secure: false, sameSite: 'no_restriction', domain: 'localhost' })).toEqual([
      'samesite-none-insecure'
    ]);
    expect(codes({ secure: false, sameSite: 'no_restriction' })).toEqual([
      'secure-missing',
      'samesite-none-insecure'
    ]);
  });

  it('recognises public hosts', () => {
    expect(isPublicHost('.github.com')).toBe(true);
    expect(isPublicHost('github.com.')).toBe(true);
    expect(isPublicHost('')).toBe(false);
  });
});
