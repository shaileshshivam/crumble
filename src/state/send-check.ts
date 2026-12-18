import { registrableDomain } from '../services/permissions';
import type { Cookie } from '../services/cookies';

/**
 * Which cookies the browser attaches to a request, and why the rest stay
 * home. Follows RFC 6265bis as Chrome implements it: host and path matching,
 * Secure only over HTTPS (localhost counts as secure), SameSite with Lax as
 * the default, and partitioned (CHIPS) cookies only under their top-level
 * site. Pure, so it runs on the cookie list without touching the network.
 */

export type RequestKind =
  /** A request from a page on the same site (link, fetch, image...). */
  | 'same-site'
  /** Following a link (top-level GET navigation) from another site. */
  | 'cross-site-navigation'
  /** A fetch, image or iframe on a page of another site. */
  | 'cross-site-embed';

export type SendRule =
  | 'expired'
  | 'domain'
  | 'host-only'
  | 'path'
  | 'secure'
  | 'samesite-strict'
  | 'samesite-lax'
  | 'partition';

export interface SendRequest {
  url: string;
  kind: RequestKind;
  /** For `cross-site-embed`: the page doing the embedding, e.g. https://news.example. */
  topLevelUrl?: string;
}

export interface SendVerdict {
  cookie: Cookie;
  sent: boolean;
  /** Every rule that keeps the cookie off this request (empty when sent). */
  blocked: SendRule[];
  /**
   * Sent to a cross-site embed only if the browser allows third-party
   * cookies: a fact about this request, which Crumble can't read.
   */
  needsThirdPartyCookies: boolean;
}

export interface SendResult {
  /** Parsed target, or null with `error` when the URL isn't usable. */
  target: { url: URL; site: string; topLevelSite: string } | null;
  error?: string;
  /** In the order Chrome writes them: longer paths first. */
  sent: SendVerdict[];
  /** Cookies of the same site that aren't sent, with their reasons. */
  notSent: SendVerdict[];
  /** The `Cookie` request header for the sent cookies. */
  header: string;
}

const LOCAL_HOSTS = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

/** Chrome treats localhost as secure: Secure cookies go to http://localhost too. */
export function isSecureContextUrl(url: URL): boolean {
  if (url.protocol === 'https:' || url.protocol === 'wss:') return true;
  return LOCAL_HOSTS.test(url.hostname) || url.hostname.endsWith('.localhost');
}

/** RFC 6265 §5.1.3 domain-match, honouring host-only cookies. */
export function domainMatches(cookie: Cookie, host: string): 'ok' | 'domain' | 'host-only' {
  const domain = cookie.domain.replace(/^\./, '').toLowerCase();
  const hostname = host.toLowerCase();
  if (cookie.hostOnly) {
    if (hostname === domain) return 'ok';
    return hostname.endsWith(`.${domain}`) ? 'host-only' : 'domain';
  }
  return hostname === domain || hostname.endsWith(`.${domain}`) ? 'ok' : 'domain';
}

/** RFC 6265 §5.1.4 path-match. */
export function pathMatches(cookiePath: string, requestPath: string): boolean {
  const path = cookiePath || '/';
  if (requestPath === path) return true;
  if (!requestPath.startsWith(path)) return false;
  return path.endsWith('/') || requestPath.charAt(path.length) === '/';
}

/** Scheme plus registrable domain: Chrome's "schemeful same-site". */
export function siteOf(url: URL): string {
  const scheme = url.protocol === 'http:' || url.protocol === 'ws:' ? 'http' : 'https';
  return `${scheme}://${registrableDomain(url.hostname.toLowerCase())}`;
}

/** Same form as a cookie's `partitionKey.topLevelSite`. */
function normalizeSite(site: string): string {
  try {
    return siteOf(new URL(site));
  } catch {
    return site;
  }
}

function parse(url: string): URL | null {
  try {
    const parsed = new URL(url.includes('://') ? url : `https://${url}`);
    return /^(https?|wss?):$/.test(parsed.protocol) ? parsed : null;
  } catch {
    return null;
  }
}

export function checkCookie(
  cookie: Cookie,
  url: URL,
  kind: RequestKind,
  topLevelSite: string,
  nowMs: number
): SendVerdict {
  const blocked: SendRule[] = [];
  if (!cookie.session && cookie.expirationDate && cookie.expirationDate * 1000 <= nowMs) {
    blocked.push('expired');
  }
  const domain = domainMatches(cookie, url.hostname);
  if (domain !== 'ok') blocked.push(domain);
  if (!pathMatches(cookie.path, url.pathname || '/')) blocked.push('path');
  if (cookie.secure && !isSecureContextUrl(url)) blocked.push('secure');

  const sameSite = cookie.sameSite === 'no_restriction' ? 'none' : cookie.sameSite;
  if (kind !== 'same-site') {
    if (sameSite === 'strict') blocked.push('samesite-strict');
    // Unspecified means Lax in Chrome.
    else if (sameSite !== 'none' && kind === 'cross-site-embed') blocked.push('samesite-lax');
  }

  const partition = cookie.partitionKey?.topLevelSite;
  if (partition && normalizeSite(partition) !== topLevelSite) blocked.push('partition');

  const sent = blocked.length === 0;
  return {
    cookie,
    sent,
    blocked,
    needsThirdPartyCookies: sent && kind === 'cross-site-embed' && !partition
  };
}

/** Explains every cookie of the target's site for one request. */
export function checkRequest(cookies: Cookie[], request: SendRequest, nowMs: number): SendResult {
  const url = parse(request.url.trim());
  if (!url) {
    return {
      target: null,
      error: 'Enter an http or https URL.',
      sent: [],
      notSent: [],
      header: ''
    };
  }
  const site = siteOf(url);
  let topLevelSite = site;
  if (request.kind === 'cross-site-embed') {
    const top = request.topLevelUrl ? parse(request.topLevelUrl.trim()) : null;
    if (!top) {
      return {
        target: null,
        error: 'Enter the site that embeds this request.',
        sent: [],
        notSent: [],
        header: ''
      };
    }
    topLevelSite = siteOf(top);
  }

  const registrable = registrableDomain(url.hostname.toLowerCase());
  const sent: SendVerdict[] = [];
  const notSent: SendVerdict[] = [];
  for (const cookie of cookies) {
    const cookieSite = registrableDomain(cookie.domain.replace(/^\./, '').toLowerCase());
    if (cookieSite !== registrable) continue;
    const verdict = checkCookie(cookie, url, request.kind, topLevelSite, nowMs);
    (verdict.sent ? sent : notSent).push(verdict);
  }
  // Chrome orders the header by path length (longest first), then creation.
  sent.sort((a, b) => (b.cookie.path?.length ?? 0) - (a.cookie.path?.length ?? 0));
  notSent.sort((a, b) => a.cookie.name.localeCompare(b.cookie.name));
  return {
    target: { url, site, topLevelSite },
    sent,
    notSent,
    header: sent.map(({ cookie }) => `${cookie.name}=${cookie.value}`).join('; ')
  };
}

/** One-line reason for a blocked rule, naming the fact that decides it. */
export function explainRule(rule: SendRule, cookie: Cookie, url: URL): string {
  switch (rule) {
    case 'expired':
      return 'Expired';
    case 'domain':
      return `Domain ${cookie.domain} doesn’t cover ${url.hostname}`;
    case 'host-only':
      return `Host-only for ${cookie.domain}, not its subdomains`;
    case 'path':
      return `Path ${cookie.path} doesn’t match ${url.pathname}`;
    case 'secure':
      return 'Secure, but the URL is not HTTPS';
    case 'samesite-strict':
      return 'SameSite=Strict: same-site requests only';
    case 'samesite-lax':
      return cookie.sameSite === 'lax'
        ? 'SameSite=Lax: not sent on cross-site embeds'
        : 'No SameSite, so Lax: not sent on cross-site embeds';
    case 'partition':
      return `Partitioned to ${cookie.partitionKey?.topLevelSite ?? 'another site'}`;
  }
}

export const RULE_TAG: Record<SendRule, string> = {
  expired: 'Expired',
  domain: 'Domain',
  'host-only': 'Host-only',
  path: 'Path',
  secure: 'Secure',
  'samesite-strict': 'SameSite',
  'samesite-lax': 'SameSite',
  partition: 'Partition'
};
