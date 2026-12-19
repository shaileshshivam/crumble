import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import { globMatch, parseQuery, pendingSite, removeToken, tokenize } from './query';

const NOW = 1_700_000_000_000;
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXNpZ25hdHVyZS1zaWduYXR1cmU';
const cookies = [
  makeCookie({
    name: '_ga',
    value: 'GA1.2.3',
    domain: '.github.com',
    secure: true,
    session: false,
    expirationDate: NOW / 1000 + 3600
  }),
  makeCookie({
    name: '_gid',
    value: 'GA1.9',
    domain: 'docs.github.com',
    session: false,
    expirationDate: NOW / 1000 + 40 * 86400
  }),
  makeCookie({
    name: 'auth',
    value: jwt,
    domain: 'app.example.com',
    httpOnly: true,
    secure: true,
    session: true,
    sameSite: 'strict'
  }),
  makeCookie({
    name: 'prefs',
    value: '{"theme":"dark"}',
    domain: 'example.com',
    sameSite: 'no_restriction',
    session: true
  }),
  makeCookie({ name: 'blob', value: 'x'.repeat(2000), domain: 'example.com', session: true }),
  makeCookie({
    name: 'chip',
    value: 'a%20b',
    domain: 'widget.test',
    partitionKey: { topLevelSite: 'https://example.com' },
    session: true
  }),
  makeCookie({
    name: 'b64',
    value: btoa('hi there!!'),
    domain: 'example.com',
    session: true
  })
];
const names = (q: string) =>
  cookies.filter((c) => parseQuery(q).matchCookie(c, NOW)).map((c) => c.name);

describe('power search', () => {
  it('plain words search names, values and domains; all must match', () => {
    expect(names('github')).toEqual(['_ga', '_gid']);
    expect(names('github ga1.2')).toEqual(['_ga']);
    expect(names('dark')).toEqual(['prefs']);
  });

  it('site:', () => {
    expect(names('site:github.com')).toEqual(['_ga', '_gid']);
    expect(names('site:docs.github')).toEqual(['_gid']);
  });

  it('name: and value:, with wildcards and negation', () => {
    expect(names('name:_g*')).toEqual(['_ga', '_gid']);
    expect(names('name:_g?d')).toEqual(['_gid']);
    expect(names('value:dark')).toEqual(['prefs']);
    expect(names('site:github -name:_gid')).toEqual(['_ga']);
    expect(names('-github site:github')).toEqual([]);
  });

  it('flags: secure, httponly, session, partitioned, is:', () => {
    expect(names('secure:yes')).toEqual(['_ga', 'auth']);
    expect(names('secure:no site:github')).toEqual(['_gid']);
    expect(names('httponly:yes')).toEqual(['auth']);
    expect(names('is:httponly')).toEqual(['auth']);
    expect(names('session:no')).toEqual(['_ga', '_gid']);
    expect(names('is:partitioned')).toEqual(['chip']);
    expect(names('-is:session')).toEqual(['_ga', '_gid']);
  });

  it('samesite:', () => {
    expect(names('samesite:strict')).toEqual(['auth']);
    expect(names('samesite:none')).toEqual(['prefs']);
  });

  it('type:', () => {
    expect(names('type:jwt')).toEqual(['auth']);
    expect(names('type:json')).toEqual(['prefs']);
    expect(names('type:url')).toEqual(['chip']);
    expect(names('type:base64')).toEqual(['b64']);
  });

  it('expires: compares time left; session cookies never match', () => {
    expect(names('expires:<1d')).toEqual(['_ga']);
    expect(names('expires:>30d')).toEqual(['_gid']);
    expect(names('expires:<2h')).toEqual(['_ga']);
  });

  it('size: counts name plus value bytes', () => {
    expect(names('size:>1kb')).toEqual(['blob']);
    expect(names('size:<5 site:github')).toEqual([]);
    expect(names('size:<=10 name:_gid')).toEqual(['_gid']);
  });

  it('quoted phrases', () => {
    expect(tokenize('value:"a b" "two words" x')).toEqual(['value:a b', 'two words', 'x']);
    expect(names('"hello"')).toEqual([]);
  });

  it('explains invalid queries instead of matching nothing', () => {
    expect(parseQuery('nmae:x').errors).toEqual(['Unknown filter “nmae:”. Did you mean “name:”?']);
    expect(parseQuery('type:xml').errors[0]).toMatch(/Unknown type “xml”. Use one of jwt, json/);
    expect(parseQuery('secure:maybe').errors[0]).toBe('“secure:” takes yes or no, not “maybe”.');
    expect(parseQuery('expires:soon').errors[0]).toMatch(/isn’t a time/);
    expect(parseQuery('size:big').errors[0]).toMatch(/isn’t a size/);
    expect(parseQuery('is:fresh').errors[0]).toMatch(/Unknown “is:fresh”/);
    expect(parseQuery('site: x').errors[0]).toBe('“site:” needs a value.');
    // Not while it's still being typed.
    expect(parseQuery('x site:').errors).toEqual([]);
    // The bad token is ignored, the rest still filters.
    expect(names('type:xml site:github')).toEqual(['_ga', '_gid']);
    // Text that only looks like a filter is searched as text.
    expect(parseQuery('https://x').errors).toEqual([]);
  });

  it('storage entries: name, value, type and size apply; cookie-only filters are noted', () => {
    const q = parseQuery('name:the* secure:yes');
    expect(q.cookieOnly).toEqual(['secure:yes']);
    expect(q.matchEntry({ key: 'theme', value: 'dark' })).toBe(true);
    expect(q.matchEntry({ key: 'cart', value: '1' })).toBe(false);
    expect(parseQuery('type:json').matchEntry({ key: 'a', value: '{"x":1}' })).toBe(true);
  });

  it('chips, removal and site suggestions', () => {
    expect(parseQuery('foo -name:x site:a').chips.map((c) => c.label)).toEqual([
      'not name:x',
      'site:a'
    ]);
    expect(removeToken('foo value:"a b" site:x', 'value:a b')).toBe('foo site:x');
    expect(pendingSite('auth site:git')).toBe('git');
    expect(pendingSite('site:')).toBe('');
    expect(pendingSite('site:git auth')).toBeNull();
  });
});

describe('wildcards', () => {
  it('match like globs', () => {
    expect(globMatch('_ga*', '_ga_abc')).toBe(true);
    expect(globMatch('_ga*', 'x_ga')).toBe(false);
    expect(globMatch('*sess?on*', 'my-session-id')).toBe(true);
    expect(globMatch('a*b*c', 'aXXbYYc')).toBe(true);
    expect(globMatch('a*b*c', 'aXXbYY')).toBe(false);
    expect(globMatch('*', '')).toBe(true);
    expect(globMatch('?', '')).toBe(false);
    expect(globMatch('(.+)[', '(.+)[')).toBe(true);
  });

  it('stay fast on long values with many stars', () => {
    const text = 'a'.repeat(200_000);
    const started = performance.now();
    expect(globMatch('*a*a*e*zz*', text)).toBe(false);
    expect(globMatch('*a*a*b', 'a'.repeat(4000))).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
