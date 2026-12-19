/**
 * Cookie formats other tools read and write: Playwright's storageState,
 * Netscape cookies.txt (curl, wget, yt-dlp, Python's http.cookiejar) and
 * Puppeteer's cookie JSON. Exports go from Chrome cookies; imports
 * normalise into Crumble's own cookie JSON, which the import plan
 * validates as usual.
 */
import type { Cookie } from '../services/cookies';
import type { StorageEntry } from '../services/page-storage';

export type ExportFormat = 'crumble' | 'playwright' | 'cookies-txt' | 'puppeteer';
export type ImportFormat = 'crumble' | 'playwright' | 'cookies-txt' | 'puppeteer';

type TitleSameSite = 'Strict' | 'Lax' | 'None';

/** Chrome's `unspecified` is treated as Lax, so tools that need a value get Lax. */
function titleSameSite(sameSite: string | undefined): TitleSameSite {
  if (sameSite === 'strict') return 'Strict';
  if (sameSite === 'no_restriction') return 'None';
  return 'Lax';
}

function chromeSameSite(value: unknown): string {
  const text = typeof value === 'string' ? value.toLowerCase() : '';
  if (text === 'strict') return 'strict';
  if (text === 'none' || text === 'no_restriction') return 'no_restriction';
  if (text === 'lax') return 'lax';
  return 'unspecified';
}

const expiresOf = (cookie: Cookie) =>
  cookie.session || !cookie.expirationDate ? -1 : Math.floor(cookie.expirationDate);

// ── Playwright ──────────────────────────────────────────────

export interface PlaywrightState {
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: TitleSameSite;
  }>;
  origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
}

/** `browserContext.storageState()` shape; load it with `newContext({ storageState })`. */
export function toPlaywrightState(
  cookies: Cookie[],
  origins: Array<{ origin: string; entries: StorageEntry[] }> = []
): PlaywrightState {
  return {
    cookies: cookies.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      // Playwright uses the same convention as Chrome: a leading dot means subdomains too.
      domain: cookie.domain,
      path: cookie.path || '/',
      expires: expiresOf(cookie),
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: titleSameSite(cookie.sameSite)
    })),
    origins: origins
      .filter((origin) => origin.origin && origin.entries.length)
      .map((origin) => ({
        origin: origin.origin,
        localStorage: origin.entries.map((entry) => ({ name: entry.key, value: entry.value }))
      }))
  };
}

// ── Puppeteer ───────────────────────────────────────────────

/** `page.setCookie(...cookies)` / `browser.setCookie(...cookies)` parameters. */
export function toPuppeteerCookies(cookies: Cookie[]) {
  return cookies.map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path || '/',
    expires: expiresOf(cookie),
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    ...(cookie.sameSite && cookie.sameSite !== 'unspecified'
      ? { sameSite: titleSameSite(cookie.sameSite) }
      : {}),
    ...(cookie.partitionKey?.topLevelSite ? { partitionKey: cookie.partitionKey.topLevelSite } : {})
  }));
}

// ── Netscape cookies.txt ────────────────────────────────────

const TXT_HEADER = [
  '# Netscape HTTP Cookie File',
  '# Exported by Crumble. Use with curl -b, wget --load-cookies, or http.cookiejar.',
  ''
];

/**
 * One line per cookie, tab-separated: domain, include-subdomains, path,
 * secure, expiry (0 for session), name, value. HttpOnly cookies get curl's
 * `#HttpOnly_` prefix, which curl and http.cookiejar understand.
 */
export function toCookiesTxt(cookies: Cookie[]): string {
  const lines = cookies
    .filter((cookie) => !/[\t\r\n]/.test(cookie.name + cookie.value))
    .map((cookie) => {
      const subdomains = !cookie.hostOnly;
      const domain =
        subdomains && !cookie.domain.startsWith('.') ? `.${cookie.domain}` : cookie.domain;
      return [
        `${cookie.httpOnly ? '#HttpOnly_' : ''}${domain}`,
        subdomains ? 'TRUE' : 'FALSE',
        cookie.path || '/',
        cookie.secure ? 'TRUE' : 'FALSE',
        String(cookie.session || !cookie.expirationDate ? 0 : Math.floor(cookie.expirationDate)),
        cookie.name,
        cookie.value
      ].join('\t');
    });
  return [...TXT_HEADER, ...lines, ''].join('\n');
}

export interface ParsedCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  hostOnly: boolean;
  expirationDate?: number;
}

export function parseCookiesTxt(text: string): ParsedCookie[] {
  const cookies: ParsedCookie[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw;
    let httpOnly = false;
    if (line.startsWith('#HttpOnly_')) {
      httpOnly = true;
      line = line.slice('#HttpOnly_'.length);
    } else if (!line.trim() || line.startsWith('#')) continue;
    const fields = line.split('\t');
    if (fields.length < 7) continue;
    const [domain = '', subdomains, path, secure, expires, name = '', ...rest] = fields;
    const includeSubdomains = subdomains?.toUpperCase() === 'TRUE';
    const expiry = Number(expires);
    cookies.push({
      name,
      value: rest.join('\t'),
      domain: includeSubdomains && !domain.startsWith('.') ? `.${domain}` : domain,
      path: path || '/',
      secure: secure?.toUpperCase() === 'TRUE',
      httpOnly,
      sameSite: 'unspecified',
      hostOnly: !includeSubdomains,
      ...(Number.isFinite(expiry) && expiry > 0 ? { expirationDate: expiry } : {})
    });
  }
  return cookies;
}

// ── import detection ────────────────────────────────────────

/** Puppeteer and Playwright cookies: `expires` (-1 for session) and title-case SameSite. */
function fromToolCookie(value: unknown): ParsedCookie | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as Record<string, unknown>;
  if (typeof c.name !== 'string' || typeof c.value !== 'string' || typeof c.domain !== 'string')
    return null;
  const expires = typeof c.expires === 'number' ? c.expires : -1;
  return {
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: typeof c.path === 'string' && c.path ? c.path : '/',
    secure: Boolean(c.secure),
    httpOnly: Boolean(c.httpOnly),
    sameSite: chromeSameSite(c.sameSite),
    hostOnly: !c.domain.startsWith('.'),
    ...(expires > 0 ? { expirationDate: expires } : {})
  };
}

export interface DetectedImport {
  format: ImportFormat;
  /** For non-Crumble formats: cookies in Crumble's import shape. */
  cookies?: ParsedCookie[];
  /** Playwright localStorage, per origin. */
  origins?: Array<{ origin: string; entries: StorageEntry[] }>;
  /** For Crumble JSON: the parsed document. */
  json?: unknown;
}

const looksLikeCookiesTxt = (text: string) =>
  /^#\s*(Netscape )?HTTP Cookie File/im.test(text) ||
  text.split(/\r?\n/).some((line) => line.replace(/^#HttpOnly_/, '').split('\t').length >= 7);

/**
 * Works out the format of pasted or loaded text. Returns null when it's
 * neither JSON nor cookies.txt; Crumble JSON is returned for the caller to
 * classify further (cookies, storage or profile).
 */
export function detectImportFormat(text: string): DetectedImport | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!/^[[{]/.test(trimmed)) {
    return looksLikeCookiesTxt(trimmed)
      ? { format: 'cookies-txt', cookies: parseCookiesTxt(trimmed) }
      : null;
  }
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (
    json &&
    typeof json === 'object' &&
    !Array.isArray(json) &&
    Array.isArray((json as PlaywrightState).cookies) &&
    Array.isArray((json as PlaywrightState).origins)
  ) {
    const state = json as { cookies: unknown[]; origins: unknown[] };
    return {
      format: 'playwright',
      cookies: state.cookies.map(fromToolCookie).filter((c): c is ParsedCookie => c !== null),
      origins: state.origins.flatMap((value) => {
        if (!value || typeof value !== 'object') return [];
        const o = value as { origin?: unknown; localStorage?: unknown };
        if (typeof o.origin !== 'string' || !Array.isArray(o.localStorage)) return [];
        const entries = o.localStorage.flatMap((item) => {
          const e = item as { name?: unknown; value?: unknown };
          return typeof e?.name === 'string' && typeof e.value === 'string'
            ? [{ key: e.name, value: e.value }]
            : [];
        });
        return [{ origin: o.origin, entries }];
      })
    };
  }
  if (Array.isArray(json)) {
    const first = json.find((item) => item && typeof item === 'object') as
      | Record<string, unknown>
      | undefined;
    if (first && 'expires' in first && !('expirationDate' in first) && 'domain' in first) {
      return {
        format: 'puppeteer',
        cookies: json.map(fromToolCookie).filter((c): c is ParsedCookie => c !== null)
      };
    }
  }
  return { format: 'crumble', json };
}

// ── copy as fetch ───────────────────────────────────────────

/**
 * A `fetch()` call carrying cookies. Browsers drop a hand-set Cookie
 * header, so this is for Node 18+, Deno or Bun.
 */
export function fetchSnippet(url: string, cookieHeader: string): string {
  return `await fetch(${JSON.stringify(url)}, {\n  headers: { Cookie: ${JSON.stringify(cookieHeader)} }\n});`;
}
