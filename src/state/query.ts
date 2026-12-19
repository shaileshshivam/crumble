import { getCookiePartitionSite } from '../../app/cookie-data.js';
import { decodeValue, type DecodedValue } from '../lib/value-decoder';
import type { Cookie } from '../services/cookies';
import type { StorageEntry } from '../services/page-storage';

/**
 * Search with filters: plain words match names, values and domains;
 * `key:value` tokens filter. A leading `-` negates a token. Problems are
 * reported (and the bad token ignored) instead of quietly matching nothing.
 *
 *   site:github  name:_ga*  value:dark  type:jwt  secure:no
 *   is:httponly  is:session  is:partitioned  is:secure
 *   samesite:none  expires:<1d  size:>1kb  -name:test
 */

export type QueryKey =
  | 'site'
  | 'name'
  | 'value'
  | 'type'
  | 'secure'
  | 'httponly'
  | 'session'
  | 'partitioned'
  | 'samesite'
  | 'expires'
  | 'size'
  | 'is';

export interface QueryChip {
  /** The token as typed, for removing it. */
  raw: string;
  key: QueryKey;
  value: string;
  negated: boolean;
  label: string;
}

export interface ParsedQuery {
  /** Plain words, lowercased; all must match. */
  words: string[];
  chips: QueryChip[];
  errors: string[];
  /** Filters that only apply to cookies, for a note in storage scopes. */
  cookieOnly: string[];
  matchCookie(cookie: Cookie, nowMs: number): boolean;
  matchEntry(entry: StorageEntry): boolean;
}

export const QUERY_KEYS: QueryKey[] = [
  'site',
  'name',
  'value',
  'type',
  'secure',
  'httponly',
  'session',
  'partitioned',
  'samesite',
  'expires',
  'size',
  'is'
];

const COOKIE_ONLY = new Set<QueryKey>([
  'site',
  'secure',
  'httponly',
  'session',
  'partitioned',
  'samesite',
  'expires'
]);

export const TYPES = [
  'jwt',
  'json',
  'url',
  'base64',
  'query',
  'timestamp',
  'uuid',
  'number',
  'boolean',
  'hex',
  'text',
  'empty'
] as const;
const IS_VALUES = ['secure', 'httponly', 'session', 'partitioned'] as const;
const SAMESITE = { strict: 'strict', lax: 'lax', none: 'no_restriction', unset: 'unspecified' };

/** Splits on spaces, keeping "quoted phrases" (also after key:) together. */
export function tokenize(input: string): string[] {
  const tokens: string[] = [];
  const re = /(-?[a-z]+:)?"([^"]*)"?|\S+/gi;
  for (const match of input.matchAll(re)) {
    tokens.push(match[2] !== undefined ? `${match[1] ?? ''}${match[2]}` : match[0]);
  }
  return tokens.filter(Boolean);
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

/** One typo away, or the same letters swapped (nmae → name). */
function closeTo(typed: string, key: string): boolean {
  if (distance(typed, key) <= (key.length > 5 ? 2 : 1)) return true;
  return typed.length === key.length && [...typed].sort().join() === [...key].sort().join();
}

/** `_ga*` style wildcards, else a substring. */
function textMatcher(pattern: string): (text: string) => boolean {
  const needle = pattern.toLowerCase();
  if (!needle.includes('*') && !needle.includes('?'))
    return (text) => text.toLowerCase().includes(needle);
  return (text) => globMatch(needle, text.toLowerCase());
}

/**
 * Whole-text match with `*` (any run) and `?` (one character). Two
 * pointers, remembering the last `*`: at most text × pattern steps, so a
 * pattern like `*a*a*b` can't stall on a long value the way a regex can.
 */
export function globMatch(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let resume = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === text[t])) {
      p += 1;
      t += 1;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p;
      resume = t;
      p += 1;
    } else if (star !== -1) {
      p = star + 1;
      resume += 1;
      t = resume;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === '*') p += 1;
  return p === pattern.length;
}

const UNITS_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  min: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  mo: 2_592_000_000,
  y: 31_536_000_000
};
const UNITS_BYTES: Record<string, number> = { b: 1, kb: 1024, k: 1024, mb: 1_048_576 };

type Compare = (actual: number) => boolean;

function comparison(
  text: string,
  units: Record<string, number>,
  defaultUnit: string
): Compare | null {
  const match = /^(<=|>=|<|>|=)?(\d+(?:\.\d+)?)([a-z]*)$/i.exec(text);
  if (!match) return null;
  const unit = (match[3] || defaultUnit).toLowerCase();
  const size = units[unit];
  if (size === undefined) return null;
  const limit = Number(match[2]) * size;
  switch (match[1] ?? '=') {
    case '<':
      return (n) => n < limit;
    case '<=':
      return (n) => n <= limit;
    case '>':
      return (n) => n > limit;
    case '>=':
      return (n) => n >= limit;
    default:
      return (n) => n === limit;
  }
}

const yesNo = (value: string): boolean | null => {
  const v = value.toLowerCase();
  if (['yes', 'y', 'true', '1', 'on'].includes(v)) return true;
  if (['no', 'n', 'false', '0', 'off'].includes(v)) return false;
  return null;
};

const decodedCache = new Map<string, DecodedValue>();
function decoded(value: string): DecodedValue {
  let result = decodedCache.get(value);
  if (!result) {
    result = decodeValue(value);
    if (decodedCache.size > 2000) decodedCache.clear();
    decodedCache.set(value, result);
  }
  return result;
}

function typeMatches(value: string, type: string): boolean {
  const result = decoded(value);
  if (type === 'url') return result.steps.includes('url');
  if (type === 'base64')
    return result.steps.includes('base64') || result.steps.includes('base64url');
  return result.kind === type;
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

interface Filter {
  cookie?: (cookie: Cookie, nowMs: number) => boolean;
  entry?: (entry: StorageEntry) => boolean;
}

export function parseQuery(input: string): ParsedQuery {
  const words: string[] = [];
  const chips: QueryChip[] = [];
  const errors: string[] = [];
  const cookieOnly: string[] = [];
  const filters: Array<{ filter: Filter; negated: boolean }> = [];

  const tokens = tokenize(input);
  for (const [index, token] of tokens.entries()) {
    const negated = token.startsWith('-') && token.length > 1;
    const body = negated ? token.slice(1) : token;
    const colon = body.indexOf(':');
    const prefix = colon > 0 ? body.slice(0, colon).toLowerCase() : '';
    const value = colon > 0 ? body.slice(colon + 1) : '';

    if (!prefix || !/^[a-z]+$/.test(prefix)) {
      if (!negated) words.push(body.toLowerCase());
      else filters.push({ filter: anyText(body), negated: true });
      continue;
    }
    if (!(QUERY_KEYS as string[]).includes(prefix)) {
      const near = QUERY_KEYS.find((key) => closeTo(prefix, key));
      if (near) {
        errors.push(`Unknown filter “${prefix}:”. Did you mean “${near}:”?`);
        continue;
      }
      // Not a filter (e.g. a URL scheme): search for it as text.
      words.push(body.toLowerCase());
      continue;
    }
    const key = prefix as QueryKey;
    if (!value) {
      // Still being typed (last token, no space after): no complaint yet.
      const typing = index === tokens.length - 1 && !/\s$/.test(input);
      if (!typing) errors.push(`“${key}:” needs a value${hintFor(key)}.`);
      continue;
    }
    const built = buildFilter(key, value);
    if (typeof built === 'string') {
      errors.push(built);
      continue;
    }
    filters.push({ filter: built, negated });
    const effectiveKey = key === 'is' ? (value.toLowerCase() as QueryKey) : key;
    if (COOKIE_ONLY.has(effectiveKey) || COOKIE_ONLY.has(key)) cookieOnly.push(token);
    chips.push({
      raw: token,
      key,
      value,
      negated,
      label: `${negated ? 'not ' : ''}${key}:${value}`
    });
  }

  const wordMatch = (fields: string[]) =>
    words.every((word) => fields.some((field) => field.toLowerCase().includes(word)));

  return {
    words,
    chips,
    errors,
    cookieOnly,
    matchCookie(cookie, nowMs) {
      if (
        !wordMatch([
          cookie.name,
          cookie.value,
          cookie.domain,
          cookie.path ?? '',
          getCookiePartitionSite(cookie)
        ])
      )
        return false;
      return filters.every(({ filter, negated }) => {
        const result = filter.cookie ? filter.cookie(cookie, nowMs) : true;
        return negated ? !result : result;
      });
    },
    matchEntry(entry) {
      if (!wordMatch([entry.key, entry.value])) return false;
      return filters.every(({ filter, negated }) => {
        // Cookie-only filters don't narrow storage (a note says so).
        if (!filter.entry) return true;
        const result = filter.entry(entry);
        return negated ? !result : result;
      });
    }
  };
}

function anyText(text: string): Filter {
  const match = textMatcher(text);
  return {
    cookie: (c) => [c.name, c.value, c.domain].some(match),
    entry: (e) => [e.key, e.value].some(match)
  };
}

function hintFor(key: QueryKey): string {
  switch (key) {
    case 'type':
      return `, one of ${TYPES.join(', ')}`;
    case 'is':
      return `, one of ${IS_VALUES.join(', ')}`;
    case 'secure':
    case 'httponly':
    case 'session':
    case 'partitioned':
      return ': yes or no';
    case 'samesite':
      return ': strict, lax, none or unset';
    case 'expires':
      return ', like <1d or >30d';
    case 'size':
      return ', like >1kb or <100';
    default:
      return '';
  }
}

function flag(key: 'secure' | 'httponly' | 'session' | 'partitioned'): (cookie: Cookie) => boolean {
  switch (key) {
    case 'secure':
      return (c) => c.secure;
    case 'httponly':
      return (c) => c.httpOnly;
    case 'session':
      return (c) => c.session || !c.expirationDate;
    case 'partitioned':
      return (c) => Boolean(c.partitionKey?.topLevelSite);
  }
}

/** A filter, or an explanation of what's wrong with the value. */
function buildFilter(key: QueryKey, value: string): Filter | string {
  const lower = value.toLowerCase();
  switch (key) {
    case 'site': {
      const site = lower.replace(/^\./, '');
      return {
        cookie: (c) => {
          const host = c.domain.replace(/^\./, '').toLowerCase();
          return host === site || host.endsWith(`.${site}`) || host.includes(site);
        }
      };
    }
    case 'name': {
      const match = textMatcher(value);
      return { cookie: (c) => match(c.name), entry: (e) => match(e.key) };
    }
    case 'value': {
      const match = textMatcher(value);
      return { cookie: (c) => match(c.value), entry: (e) => match(e.value) };
    }
    case 'type':
      if (!(TYPES as readonly string[]).includes(lower))
        return `Unknown type “${value}”. Use one of ${TYPES.join(', ')}.`;
      return {
        cookie: (c) => typeMatches(c.value, lower),
        entry: (e) => typeMatches(e.value, lower)
      };
    case 'secure':
    case 'httponly':
    case 'session':
    case 'partitioned': {
      const want = yesNo(value);
      if (want === null) return `“${key}:” takes yes or no, not “${value}”.`;
      const test = flag(key);
      return { cookie: (c) => test(c) === want };
    }
    case 'is':
      if (!(IS_VALUES as readonly string[]).includes(lower))
        return `Unknown “is:${value}”. Use is:${IS_VALUES.join(', is:')}.`;
      return { cookie: flag(lower as (typeof IS_VALUES)[number]) };
    case 'samesite': {
      const want = SAMESITE[lower as keyof typeof SAMESITE];
      if (!want) return `“samesite:” takes strict, lax, none or unset, not “${value}”.`;
      return { cookie: (c) => (c.sameSite ?? 'unspecified') === want };
    }
    case 'expires': {
      const compare = comparison(value, UNITS_MS, 'd');
      if (!compare)
        return `“expires:${value}” isn’t a time. Try expires:<1d, expires:>30d or expires:<2h.`;
      return {
        // Time left; session cookies have no expiry to compare.
        cookie: (c, nowMs) =>
          !c.session && Boolean(c.expirationDate) && compare(c.expirationDate! * 1000 - nowMs)
      };
    }
    case 'size': {
      const compare = comparison(value, UNITS_BYTES, 'b');
      if (!compare) return `“size:${value}” isn’t a size. Try size:>1kb or size:<100.`;
      return {
        cookie: (c) => compare(bytes(c.name) + bytes(c.value)),
        entry: (e) => compare(bytes(e.key) + bytes(e.value))
      };
    }
  }
}

/** Removes one token (as typed) from the query text. */
export function removeToken(input: string, raw: string): string {
  const tokens = tokenize(input);
  const index = tokens.indexOf(raw);
  if (index === -1) return input;
  tokens.splice(index, 1);
  return tokens.map((t) => (/\s/.test(t) ? quote(t) : t)).join(' ');
}

function quote(token: string): string {
  const colon = token.indexOf(':');
  return colon > 0 && /^-?[a-z]+$/i.test(token.slice(0, colon))
    ? `${token.slice(0, colon + 1)}"${token.slice(colon + 1)}"`
    : `"${token}"`;
}

/** The `site:` being typed at the end of the query, for suggestions. */
export function pendingSite(input: string): string | null {
  const match = /(?:^|\s)-?site:([^\s"]*)$/i.exec(input);
  return match ? match[1]!.toLowerCase() : null;
}
