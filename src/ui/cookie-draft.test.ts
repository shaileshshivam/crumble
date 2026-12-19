import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import { draftFromCookie, recordFromDraft, validateCookieDraft } from './cookie-draft';

const NOW = 1_800_000_000_000;
const tab = { domain: 'app.example.com', url: 'https://app.example.com/x' };

describe('cookie draft', () => {
  it('defaults new cookies to safe, host-only values for the tab', () => {
    const draft = draftFromCookie(null, tab, NOW);
    expect(draft).toMatchObject({
      domain: 'app.example.com',
      hostOnly: true,
      secure: true,
      session: true,
      sameSite: 'lax',
      topLevelSite: 'https://example.com'
    });
    expect(
      draftFromCookie(null, { domain: 'localhost', url: 'http://localhost:3000/' }, NOW).secure
    ).toBe(false);
    // The partition is the page's schemeful site, not its last two labels.
    expect(
      draftFromCookie(
        null,
        { domain: 'shop.example.co.uk', url: 'https://shop.example.co.uk/' },
        NOW
      ).topLevelSite
    ).toBe('https://example.co.uk');
    expect(
      draftFromCookie(null, { domain: 'alice.github.io', url: 'https://alice.github.io/' }, NOW)
        .topLevelSite
    ).toBe('https://alice.github.io');
  });

  it('round-trips an existing domain cookie with expiry and partition', () => {
    const cookie = makeCookie({
      name: 'p',
      domain: '.example.com',
      value: 'v',
      secure: true,
      sameSite: 'no_restriction',
      expirationDate: NOW / 1000 + 3600,
      storeId: '1',
      partitionKey: { topLevelSite: 'https://top.com' }
    });
    const draft = draftFromCookie(cookie, tab, NOW);
    expect(draft).toMatchObject({
      domain: 'example.com',
      hostOnly: false,
      session: false,
      partitioned: true
    });
    expect(validateCookieDraft(draft, NOW)).toEqual({});
    const record = recordFromDraft(draft, cookie);
    expect(record).toMatchObject({
      domain: '.example.com',
      hostOnly: false,
      storeId: '1',
      partitionKey: { topLevelSite: 'https://top.com' }
    });
    // datetime-local has minute precision.
    expect(Math.abs(record.expirationDate! - (NOW / 1000 + 3600))).toBeLessThan(60);
  });

  it('keeps the partition’s cross-site flag, so an edit replaces the cookie', () => {
    const firstParty = makeCookie({
      name: 'chip',
      domain: 'localhost',
      secure: true,
      partitionKey: { topLevelSite: 'http://localhost', hasCrossSiteAncestor: false }
    });
    const embedded = makeCookie({
      name: 'chip',
      domain: 'localhost',
      secure: true,
      partitionKey: { topLevelSite: 'http://localhost', hasCrossSiteAncestor: true }
    });
    for (const cookie of [firstParty, embedded]) {
      const draft = { ...draftFromCookie(cookie, tab, NOW), value: 'edited' };
      expect(validateCookieDraft(draft, NOW)).toEqual({});
      expect(recordFromDraft(draft, cookie).partitionKey).toEqual(cookie.partitionKey);
    }
    // New cookies: an embed's cookie (other site) is cross-site; the site's own isn't.
    const fresh = draftFromCookie(null, tab, NOW);
    const make = (domain: string) =>
      recordFromDraft(
        {
          ...fresh,
          name: 'n',
          domain,
          partitioned: true,
          secure: true,
          topLevelSite: 'https://top.com'
        },
        null
      ).partitionKey;
    expect(make('widget.example')).toEqual({
      topLevelSite: 'https://top.com',
      hasCrossSiteAncestor: true
    });
    expect(make('cdn.top.com')).toEqual({
      topLevelSite: 'https://top.com',
      hasCrossSiteAncestor: false
    });
  });

  it('flags what browsers would reject', () => {
    const base = draftFromCookie(null, tab, NOW);
    const errors = (patch: Partial<typeof base>) => validateCookieDraft({ ...base, ...patch }, NOW);
    expect(errors({ name: '' }).name).toBe('Enter a name.');
    expect(errors({ name: 'a b' }).name).toMatch(/spaces/);
    expect(errors({ name: 'x', value: 'a;b' }).value).toMatch(/“;”/);
    expect(errors({ name: 'x', domain: 'https://x.com' }).domain).toMatch(/bare domain/);
    expect(errors({ name: 'x', path: 'x' }).path).toMatch(/start with/);
    expect(errors({ name: 'x', session: false, expires: '2000-01-01T00:00' }).expires).toMatch(
      /past/
    );
    expect(errors({ name: '__Secure-x', secure: false }).name).toMatch(/__Secure-/);
    expect(errors({ name: '__Host-x', hostOnly: false }).name).toMatch(/__Host-/);
    expect(errors({ name: 'x', sameSite: 'no_restriction', secure: false }).sameSite).toMatch(
      /requires Secure/
    );
    expect(errors({ name: 'x', partitioned: true, secure: false }).secure).toMatch(
      /must be Secure/
    );
    expect(
      errors({ name: 'x', partitioned: true, topLevelSite: 'example.com' }).topLevelSite
    ).toMatch(/https:/);
    // An http partition (Chrome uses one for localhost) can be kept.
    expect(
      errors({ name: 'x', partitioned: true, topLevelSite: 'http://localhost' }).topLevelSite
    ).toBeUndefined();
    // Size: name plus value, in UTF-8 bytes, as browsers count them.
    expect(errors({ name: 'x', value: 'y'.repeat(4095) }).value).toBeUndefined();
    expect(errors({ name: 'x', value: 'y'.repeat(4096) }).value).toBe(
      'Name and value are 4,097 bytes. Browsers keep at most 4,096.'
    );
    expect(errors({ name: 'x', value: '✓'.repeat(1366) }).value).toMatch(/4,099 bytes/);
  });
});
