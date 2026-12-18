import { describe, expect, it } from 'vitest';
import { createCookieImportPlan } from '../../app/cookie-transfer.js';
import { makeCookie } from '../test/fakes';
import {
  detectImportFormat,
  fetchSnippet,
  parseCookiesTxt,
  toCookiesTxt,
  toPlaywrightState,
  toPuppeteerCookies
} from './cookie-formats';

const host = makeCookie({
  name: 'sid',
  domain: 'app.test',
  hostOnly: true,
  value: 'abc',
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  session: false,
  expirationDate: 2_000_000_000.5
});
const wide = makeCookie({
  name: 'pref',
  domain: '.app.test',
  hostOnly: false,
  value: 'a=b c',
  path: '/shop',
  sameSite: 'unspecified',
  session: true
});

describe('cookie formats', () => {
  it('writes cookies.txt that reads back the same', () => {
    const text = toCookiesTxt([host, wide]);
    expect(text).toContain('# Netscape HTTP Cookie File');
    expect(text).toContain('#HttpOnly_app.test\tFALSE\t/\tTRUE\t2000000000\tsid\tabc');
    expect(text).toContain('.app.test\tTRUE\t/shop\tFALSE\t0\tpref\ta=b c');
    expect(parseCookiesTxt(text)).toEqual([
      expect.objectContaining({
        name: 'sid',
        domain: 'app.test',
        hostOnly: true,
        httpOnly: true,
        secure: true,
        expirationDate: 2_000_000_000
      }),
      expect.objectContaining({
        name: 'pref',
        domain: '.app.test',
        hostOnly: false,
        path: '/shop',
        value: 'a=b c'
      })
    ]);
    expect(parseCookiesTxt(text)[1]).not.toHaveProperty('expirationDate');
  });

  it('skips cookies whose text would break the tab format', () => {
    expect(toCookiesTxt([{ ...host, value: 'a\tb' }])).not.toContain('sid');
  });

  it('exports Playwright storageState with localStorage, and reads it back', () => {
    const state = toPlaywrightState(
      [host, wide],
      [
        { origin: 'https://app.test', entries: [{ key: 'k', value: 'v' }] },
        { origin: 'https://empty.test', entries: [] }
      ]
    );
    expect(state.cookies[0]).toEqual({
      name: 'sid',
      value: 'abc',
      domain: 'app.test',
      path: '/',
      expires: 2_000_000_000,
      httpOnly: true,
      secure: true,
      sameSite: 'Strict'
    });
    expect(state.cookies[1]).toMatchObject({ expires: -1, sameSite: 'Lax' });
    expect(state.origins).toEqual([
      { origin: 'https://app.test', localStorage: [{ name: 'k', value: 'v' }] }
    ]);

    const detected = detectImportFormat(JSON.stringify(state));
    expect(detected?.format).toBe('playwright');
    expect(detected?.origins).toEqual([
      { origin: 'https://app.test', entries: [{ key: 'k', value: 'v' }] }
    ]);
    const plan = createCookieImportPlan(detected?.cookies, 1_000_000_000_000);
    expect(plan.invalidCount).toBe(0);
    expect(plan.validEntries[0]).toMatchObject({
      name: 'sid',
      hostOnly: true,
      sameSite: 'strict',
      expirationDate: 2_000_000_000
    });
    expect(plan.validEntries[1]).toMatchObject({
      name: 'pref',
      hostOnly: false,
      expirationDate: undefined
    });
  });

  it('exports Puppeteer cookies and detects them on import', () => {
    const cookies = toPuppeteerCookies([
      wide,
      { ...host, partitionKey: { topLevelSite: 'https://top.test' } }
    ]);
    expect(cookies[0]).not.toHaveProperty('sameSite');
    expect(cookies[1]).toMatchObject({ sameSite: 'Strict', partitionKey: 'https://top.test' });
    const detected = detectImportFormat(JSON.stringify(cookies));
    expect(detected?.format).toBe('puppeteer');
    expect(detected?.cookies?.[1]).toMatchObject({
      sameSite: 'strict',
      expirationDate: 2_000_000_000
    });
  });

  it('tells Crumble JSON, cookies.txt and junk apart', () => {
    expect(detectImportFormat('[{"name":"a","value":"1","domain":"x.test"}]')?.format).toBe(
      'crumble'
    );
    expect(detectImportFormat('x.test\tFALSE\t/\tFALSE\t0\ta\t1')?.format).toBe('cookies-txt');
    expect(detectImportFormat('hello world')).toBeNull();
    expect(detectImportFormat('{broken')).toBeNull();
    expect(detectImportFormat('   ')).toBeNull();
  });

  it('writes a fetch call', () => {
    expect(fetchSnippet('https://a.test/', 'a=1')).toBe(
      'await fetch("https://a.test/", {\n  headers: { Cookie: "a=1" }\n});'
    );
  });
});
