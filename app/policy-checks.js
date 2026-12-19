// @ts-check

/**
 * Cookie warnings. Each one is a fact about what the browser will do, never
 * a guess from a cookie's name or a style preference:
 *
 * - secure-missing: not Secure on a public site, so the browser also sends
 *   it over unencrypted http://. Skipped for hosts that never reach the
 *   public internet (localhost, IPs, intranet names, reserved TLDs), where
 *   plain HTTP during development is normal.
 * - samesite-none-insecure: SameSite=None without Secure, which browsers
 *   reject.
 */

/** TLDs reserved for testing, documentation or private networks. */
const PRIVATE_TLDS = new Set([
  'localhost',
  'test',
  'example',
  'invalid',
  'local',
  'internal',
  'lan',
  'home',
  'corp',
  'localdomain',
  'intranet',
  'private'
]);

/**
 * Whether a cookie domain belongs to a public website.
 * @param {string} domain
 */
export function isPublicHost(domain) {
  const host = domain.replace(/^\./, '').replace(/\.$/, '').toLowerCase();
  if (!host) return false;
  // IPv6 or IPv4 literal.
  if (host.includes(':') || host.startsWith('[')) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  const labels = host.split('.');
  // Single-label names (intranet hosts) don't resolve publicly.
  if (labels.length < 2) return false;
  if (host.endsWith('.home.arpa')) return false;
  return !PRIVATE_TLDS.has(labels[labels.length - 1] ?? '');
}

/**
 * @param {chrome.cookies.Cookie} cookie
 * @returns {Array<{ code: 'secure-missing' | 'samesite-none-insecure'; message: string }>}
 */
export function evaluateCookiePolicies(cookie) {
  /** @type {Array<{ code: 'secure-missing' | 'samesite-none-insecure'; message: string }>} */
  const warnings = [];

  if (!cookie.secure && isPublicHost(cookie.domain ?? '')) {
    warnings.push({
      code: 'secure-missing',
      message: 'Not Secure on a public site: also sent over unencrypted HTTP.'
    });
  }

  if (cookie.sameSite === 'no_restriction' && !cookie.secure) {
    warnings.push({
      code: 'samesite-none-insecure',
      message: 'SameSite=None requires Secure; browsers reject it otherwise.'
    });
  }

  return warnings;
}
