import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import { cookieCopyFormats, cookieKind, shortExpiry } from './format';

const NOW = 1_800_000_000_000;

describe('format', () => {
  it('shows compact expiry', () => {
    const at = (seconds: number) =>
      makeCookie({ name: 'a', domain: 'x.com', expirationDate: NOW / 1000 + seconds });
    expect(shortExpiry(at(365 * 86400 - 5), NOW)).toBe('1 yr');
    expect(shortExpiry(at(40 * 86400), NOW)).toBe('1 mo');
    expect(shortExpiry(at(3000), NOW)).toBe('50 min');
    expect(shortExpiry(at(-10), NOW)).toBe('Expired');
    expect(shortExpiry(makeCookie({ name: 'a', domain: 'x.com' }), NOW)).toBe('Session');
  });

  it('builds Set-Cookie and cURL with safe quoting', () => {
    const cookie = makeCookie({
      name: 'sid',
      domain: '.x.com',
      value: "a'b",
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      hostOnly: false
    });
    const byLabel = Object.fromEntries(cookieCopyFormats(cookie).map((f) => [f.label, f.text]));
    expect(byLabel['Set-Cookie']).toBe(
      "Set-Cookie: sid=a'b; Domain=.x.com; Path=/; Secure; HttpOnly; SameSite=Strict"
    );
    expect(byLabel.cURL).toBe(`curl -b 'sid=a'\\''b' 'https://x.com/'`);
  });

  it('guesses a kind for the row icon', () => {
    expect(cookieKind({ name: 'session_id' })).toBe('auth');
    expect(cookieKind({ name: '_ga' })).toBe('analytics');
    expect(cookieKind({ name: 'x', partitionKey: { topLevelSite: 'https://a.com' } })).toBe(
      'embed'
    );
  });
});
