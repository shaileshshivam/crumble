import { fetchSnippet } from '../lib/cookie-formats';
import { formatSameSite, getCookiePartitionSite } from '../../app/cookie-data.js';
import { decodeValue, primaryValueTag } from '../lib/value-decoder';
import type { Cookie } from '../services/cookies';

export type CookieKind = 'auth' | 'analytics' | 'pref' | 'device' | 'embed' | 'generic';

const KIND_PATTERNS: Array<[CookieKind, RegExp]> = [
  [
    'auth',
    /(sess|sid\b|^sid|auth|token|login|logged|jwt|csrf|xsrf|remember|user_session|account)/i
  ],
  [
    'analytics',
    /^(_ga|_gid|_gat|_fbp|_fbc|_octo|_hj|_pk_|amp_|ajs_|mp_|_uet|_clck|_clsk|__utm|optimizely|intercom)|analytics|tracking/i
  ],
  [
    'pref',
    /(theme|color|lang|locale|^tz$|timezone|pref|consent|cookieyes|gdpr|ccpa|currency|region|mode)/i
  ],
  ['device', /(device|cpu|bucket|fingerprint|visitor|uuid|_id$|^id$|machine|client)/i]
];

/** A light-touch guess at what a cookie is for, used only for its icon. */
export function cookieKind(cookie: Pick<Cookie, 'name' | 'partitionKey'>): CookieKind {
  if (cookie.partitionKey?.topLevelSite) return 'embed';
  for (const [kind, pattern] of KIND_PATTERNS) if (pattern.test(cookie.name)) return kind;
  return 'generic';
}

const typeCache = new Map<string, string | null>();
/** Short tag for what decoding finds in a value (JWT, JSON, URL…), cached. */
export function valueTag(value: string): string | null {
  if (!value) return null;
  const cached = typeCache.get(value);
  if (cached !== undefined) return cached;
  const tag = primaryValueTag(decodeValue(value));
  if (typeCache.size > 2000) typeCache.clear();
  typeCache.set(value, tag);
  return tag;
}

export function maskValue(value: string): string {
  return '•'.repeat(Math.min(24, Math.max(8, value.length || 8)));
}

/** What a partitioned cookie's partition means, for tooltips. */
export function partitionHint(topLevelSite: string): string {
  return `Partitioned: only sent when this site is embedded on ${topLevelSite.replace(/^https?:\/\//, '')}. Each top-level site gets its own copy.`;
}

/** Short label for a warning, sized for a list row tag. */
export function shortIssue(code: string): string {
  switch (code) {
    case 'secure-missing':
      return 'Not Secure';
    case 'samesite-none-insecure':
      return 'None needs Secure';
    default:
      return code;
  }
}

export function hostOf(cookie: Pick<Cookie, 'domain'>): string {
  return cookie.domain.replace(/^\./, '');
}

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60]
];

/** "52 min", "11 mo", "1 yr": compact expiry for list rows. */
export function shortExpiry(cookie: Cookie, nowMs: number): string {
  if (cookie.session || !cookie.expirationDate) return 'Session';
  const seconds = cookie.expirationDate - nowMs / 1000;
  if (seconds <= 0) return 'Expired';
  const short: Record<string, string> = {
    year: 'yr',
    month: 'mo',
    day: 'd',
    hour: 'h',
    minute: 'min'
  };
  // A year minus a few seconds should read "1 yr", not "12 mo".
  if (seconds >= 350 * 24 * 3600)
    return `${Math.max(1, Math.round(seconds / (365 * 24 * 3600)))} yr`;
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return `${Math.floor(seconds / size)} ${short[unit]}`;
  }
  return '<1 min';
}

/** Expires within a day: shown in the warning colour. */
export function expiresSoon(cookie: Cookie, nowMs: number): boolean {
  if (cookie.session || !cookie.expirationDate) return false;
  const seconds = cookie.expirationDate - nowMs / 1000;
  return seconds > 0 && seconds < 24 * 3600;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function relativeTime(targetMs: number, nowMs: number): string {
  const seconds = (targetMs - nowMs) / 1000;
  const abs = Math.abs(seconds);
  for (const [unit, size] of UNITS) {
    if (abs >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return relative.format(Math.round(seconds), 'second');
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export function longDate(ms: number): string {
  return dateFormat.format(new Date(ms));
}

export function byteSize(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
}

export interface CopyFormat {
  label: string;
  text: string;
}

/** "Copy as" options for a cookie. */
export function cookieCopyFormats(cookie: Cookie): CopyFormat[] {
  const host = hostOf(cookie);
  const pair = `${cookie.name}=${cookie.value}`;
  const attrs = [
    `Domain=${cookie.hostOnly ? host : cookie.domain}`,
    `Path=${cookie.path}`,
    cookie.expirationDate && !cookie.session
      ? `Expires=${new Date(cookie.expirationDate * 1000).toUTCString()}`
      : null,
    cookie.secure ? 'Secure' : null,
    cookie.httpOnly ? 'HttpOnly' : null,
    cookie.sameSite && cookie.sameSite !== 'unspecified'
      ? `SameSite=${formatSameSite(cookie.sameSite)}`
      : null,
    getCookiePartitionSite(cookie) ? 'Partitioned' : null
  ].filter(Boolean);
  const scheme = cookie.secure ? 'https' : 'http';
  return [
    { label: 'name=value', text: pair },
    { label: 'Header', text: `Cookie: ${pair}` },
    { label: 'Set-Cookie', text: `Set-Cookie: ${[pair, ...attrs].join('; ')}` },
    {
      label: 'cURL',
      text: `curl -b ${shellQuote(pair)} ${shellQuote(`${scheme}://${host}${cookie.path}`)}`
    },
    { label: 'fetch', text: fetchSnippet(`${scheme}://${host}${cookie.path}`, pair) },
    { label: 'JSON', text: JSON.stringify(cookie, null, 2) }
  ];
}

export function storageCopyFormats(area: string, key: string, value: string): CopyFormat[] {
  return [
    { label: 'JS', text: `${area}.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)})` },
    { label: 'JSON', text: JSON.stringify({ key, value }, null, 2) }
  ];
}

function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** Plain-language reading of a policy-check code. */
export function explainIssue(code: string): string {
  switch (code) {
    case 'secure-missing':
      return 'Not marked Secure, so the browser also sends it over unencrypted http:// connections to this site, where anyone on the network can read or change it.';
    case 'samesite-none-insecure':
      return 'SameSite=None only works with Secure. Browsers reject this cookie when the site sets it.';
    default:
      return code;
  }
}
