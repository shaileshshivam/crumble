import { describe, expect, it } from 'vitest';
import { makeCookie } from '../test/fakes';
import {
  bytesOf,
  cookieBytes,
  largestCookies,
  pageHeaderSize,
  percentOf,
  siteSizes
} from './sizes';

describe('sizes', () => {
  it('counts name plus value in UTF-8 bytes', () => {
    expect(cookieBytes(makeCookie({ name: 'a', domain: 'x.com', value: 'é' }))).toBe(3);
    expect(bytesOf('🍪')).toBe(4);
  });

  it('totals per site and finds the largest cookies', () => {
    const cookies = [
      makeCookie({ name: 'big', domain: 'a.com', value: 'x'.repeat(100) }),
      makeCookie({ name: 's', domain: 'www.a.com', value: '1' }),
      makeCookie({ name: 'b', domain: 'b.com', value: '12' })
    ];
    expect(siteSizes(cookies)).toEqual([
      expect.objectContaining({ site: 'a.com', count: 2, bytes: 105, largestBytes: 103 }),
      expect.objectContaining({ site: 'b.com', count: 1, bytes: 3 })
    ]);
    expect(largestCookies(cookies, 2).map((entry) => entry.cookie.name)).toEqual(['big', 'b']);
  });

  it('sizes the Cookie header a page sends', () => {
    const cookies = [
      makeCookie({ name: 'a', domain: 'app.test', value: '1' }),
      makeCookie({ name: 'b', domain: '.app.test', hostOnly: false, value: '22' }),
      makeCookie({ name: 'other', domain: 'other.test', value: 'x' })
    ];
    // "a=1; b=22" or "b=22; a=1": 9 bytes either way.
    expect(pageHeaderSize(cookies, 'https://app.test/', 0)).toEqual({ count: 2, bytes: 9 });
    expect(pageHeaderSize(cookies, 'chrome://settings', 0)).toBeNull();
  });

  it('never rounds a value under the limit up to 100%', () => {
    expect(percentOf(4095, 4096)).toBe(99);
    expect(percentOf(5000, 4096)).toBe(100);
  });
});
