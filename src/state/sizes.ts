import type { Cookie } from '../services/cookies';
import { checkRequest } from './send-check';
import { siteOfCookie } from './selectors';

/**
 * Browser limits, as Chrome enforces them (and RFC 6265bis recommends):
 * a cookie's name plus value may be at most 4096 bytes (larger ones are
 * refused when set); a site keeps at most 180 cookies, and going over
 * removes the least recently used until 150 remain.
 */
export const COOKIE_MAX_BYTES = 4096;
export const SITE_MAX_COOKIES = 180;
export const SITE_PURGE_TO = 150;
/**
 * A common server default for one request header line: nginx's
 * large_client_header_buffers (8k) and Apache's LimitRequestFieldSize
 * (8190). Information, not a browser rule.
 */
export const HEADER_COMMON_LIMIT = 8192;

const encoder = new TextEncoder();
export const bytesOf = (text: string) => encoder.encode(text).length;

/** What counts toward the 4096-byte limit. */
export const cookieBytes = (cookie: Cookie) => bytesOf(cookie.name) + bytesOf(cookie.value);

export interface SiteSize {
  site: string;
  count: number;
  bytes: number;
  largest: Cookie | null;
  largestBytes: number;
}

/** Cookie count and bytes per site, biggest first. */
export function siteSizes(cookies: Cookie[]): SiteSize[] {
  const sites = new Map<string, SiteSize>();
  for (const cookie of cookies) {
    const site = siteOfCookie(cookie);
    const size = sites.get(site) ?? { site, count: 0, bytes: 0, largest: null, largestBytes: 0 };
    const bytes = cookieBytes(cookie);
    size.count += 1;
    size.bytes += bytes;
    if (bytes > size.largestBytes) {
      size.largest = cookie;
      size.largestBytes = bytes;
    }
    sites.set(site, size);
  }
  return [...sites.values()].sort((a, b) => b.bytes - a.bytes || a.site.localeCompare(b.site));
}

/** The largest cookies, with their share of the per-cookie limit. */
export function largestCookies(cookies: Cookie[], limit = 8) {
  return cookies
    .map((cookie) => ({ cookie, bytes: cookieBytes(cookie) }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, limit);
}

export interface HeaderSize {
  count: number;
  /** Bytes of the header value, `a=1; b=2`. */
  bytes: number;
}

/** The `Cookie` header the page's own (same-site) requests carry. */
export function pageHeaderSize(cookies: Cookie[], url: string, nowMs: number): HeaderSize | null {
  if (!/^https?:/.test(url)) return null;
  const result = checkRequest(cookies, { url, kind: 'same-site' }, nowMs);
  if (!result.target) return null;
  return { count: result.sent.length, bytes: bytesOf(result.header) };
}

/** Share of a limit, 0–100, rounded down so 4095/4096 never reads 100%. */
export const percentOf = (value: number, limit: number) =>
  Math.min(100, Math.floor((value / limit) * 100));
