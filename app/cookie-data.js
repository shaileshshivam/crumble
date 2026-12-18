// @ts-check

import { isCookieInCurrentDomain } from './domain-context.js';

/**
 * Legacy pin key (`domain:name`). Kept only so pins saved by older versions
 * still resolve; new pins use {@link getCookieIdentityKey}.
 *
 * @param {{domain: string, name: string}} cookie
 * @returns {string}
 */
export function getCookieStorageKey(cookie) {
  return `${cookie.domain}:${cookie.name}`;
}

/**
 * @typedef {{ topLevelSite?: string | undefined; hasCrossSiteAncestor?: boolean | undefined }} CookiePartitionKey
 */

/**
 * @typedef {{
 *   name: string;
 *   domain: string;
 *   path?: string | undefined;
 *   storeId?: string | undefined;
 *   partitionKey?: CookiePartitionKey | null | undefined;
 * }} CookieIdentityFields
 */

/**
 * @param {{ partitionKey?: CookiePartitionKey | null | undefined }} cookie
 * @returns {string}
 */
export function getCookiePartitionSite(cookie) {
  const site = cookie && cookie.partitionKey && cookie.partitionKey.topLevelSite;
  return typeof site === 'string' ? site : '';
}

/**
 * Full browser identity of a cookie: two cookies may share a name and domain
 * but differ in path, store or partition, and the browser treats them as
 * distinct.
 *
 * @param {CookieIdentityFields} cookie
 * @returns {string}
 */
export function getCookieIdentityKey(cookie) {
  const path = cookie.path || '/';
  const storeId = cookie.storeId || '0';
  const partition = getCookiePartitionSite(cookie);
  return [storeId, cookie.domain, path, cookie.name, partition].join('|');
}

/**
 * @param {CookieIdentityFields} a
 * @param {CookieIdentityFields} b
 * @returns {boolean}
 */
export function isSameCookieIdentity(a, b) {
  return getCookieIdentityKey(a) === getCookieIdentityKey(b);
}

/**
 * @param {Record<string, boolean>} pinnedCookies
 * @param {CookieIdentityFields} cookie
 * @returns {boolean}
 */
export function isCookiePinned(pinnedCookies, cookie) {
  if (!pinnedCookies || !cookie) return false;
  return Boolean(
    pinnedCookies[getCookieIdentityKey(cookie)] || pinnedCookies[getCookieStorageKey(cookie)]
  );
}

/**
 * Returns a new pin map with the cookie's pin toggled. Any legacy key for the
 * cookie is dropped so it cannot keep the pin alive after unpinning.
 *
 * @param {Record<string, boolean>} pinnedCookies
 * @param {CookieIdentityFields} cookie
 * @returns {Record<string, boolean>}
 */
export function togglePinnedCookie(pinnedCookies, cookie) {
  const next = { ...pinnedCookies };
  const wasPinned = isCookiePinned(next, cookie);
  delete next[getCookieStorageKey(cookie)];
  delete next[getCookieIdentityKey(cookie)];
  if (!wasPinned) {
    next[getCookieIdentityKey(cookie)] = true;
  }
  return next;
}

/**
 * Removes any pin (new or legacy key) for the cookie.
 *
 * @param {Record<string, boolean>} pinnedCookies
 * @param {CookieIdentityFields} cookie
 * @returns {Record<string, boolean>}
 */
export function unpinCookie(pinnedCookies, cookie) {
  const next = { ...pinnedCookies };
  delete next[getCookieStorageKey(cookie)];
  delete next[getCookieIdentityKey(cookie)];
  return next;
}

/**
 * Exported or stored cookies from older versions have no `hostOnly` field.
 * Chrome reports domain cookies with a leading dot and host-only cookies
 * without one, so the dot is a reliable fallback signal.
 *
 * @param {{ domain?: unknown | undefined; hostOnly?: unknown | undefined }} cookie
 * @returns {boolean}
 */
export function resolveHostOnly(cookie) {
  if (typeof cookie.hostOnly === 'boolean') return cookie.hostOnly;
  return typeof cookie.domain === 'string' && cookie.domain !== '' && !cookie.domain.startsWith('.');
}

/**
 * @param {unknown} value
 * @returns {CookiePartitionKey | undefined}
 */
export function normalizePartitionKey(value) {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = /** @type {{ topLevelSite?: unknown; hasCrossSiteAncestor?: unknown }} */ (value);
  if (typeof candidate.topLevelSite !== 'string' || !candidate.topLevelSite) return undefined;
  /** @type {CookiePartitionKey} */
  const key = { topLevelSite: candidate.topLevelSite };
  if (typeof candidate.hasCrossSiteAncestor === 'boolean') {
    key.hasCrossSiteAncestor = candidate.hasCrossSiteAncestor;
  }
  return key;
}

const VALID_SAME_SITE = new Set(['no_restriction', 'lax', 'strict', 'unspecified']);

/**
 * Builds the argument for `chrome.cookies.set` from a cookie-like record.
 *
 * - Host-only cookies are written without `domain`; passing a domain would
 *   silently turn them into domain cookies sent to every subdomain.
 * - Partitioned (CHIPS) cookies keep their `partitionKey`, otherwise they
 *   would be recreated as ordinary third-party cookies.
 *
 * @param {{
 *   name: string;
 *   value: string;
 *   domain: string;
 *   path?: string | undefined;
 *   secure?: boolean | undefined;
 *   httpOnly?: boolean | undefined;
 *   sameSite?: string | null | undefined;
 *   expirationDate?: number | undefined;
 *   storeId?: string | undefined;
 *   hostOnly?: boolean | undefined;
 *   partitionKey?: CookiePartitionKey | null | undefined;
 * }} cookie
 * @param {{ nowMs?: number | undefined }} [options]
 * @returns {chrome.cookies.SetDetails}
 */
export function buildCookieSetDetails(cookie, options = {}) {
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const path = cookie.path && cookie.path.startsWith('/') ? cookie.path : `/${cookie.path || ''}`;
  const partitionKey = normalizePartitionKey(cookie.partitionKey);
  // Browsers require Secure on partitioned cookies.
  const secure = Boolean(cookie.secure) || Boolean(partitionKey);
  const hostOnly = resolveHostOnly(cookie);

  /** @type {Record<string, unknown>} */
  const details = {
    url: deriveCookieUrl({ domain: cookie.domain, path, secure }),
    name: cookie.name,
    value: typeof cookie.value === 'string' ? cookie.value : '',
    path,
    secure,
    httpOnly: Boolean(cookie.httpOnly)
  };

  if (!hostOnly) {
    details.domain = cookie.domain.startsWith('.') ? cookie.domain : `.${cookie.domain}`;
  }

  const sameSite = typeof cookie.sameSite === 'string' ? cookie.sameSite : '';
  details.sameSite = VALID_SAME_SITE.has(sameSite) ? sameSite : 'unspecified';

  if (typeof cookie.expirationDate === 'number' && cookie.expirationDate * 1000 > nowMs) {
    details.expirationDate = cookie.expirationDate;
  }

  if (typeof cookie.storeId === 'string' && cookie.storeId) {
    details.storeId = cookie.storeId;
  }

  if (partitionKey) {
    details.partitionKey = partitionKey;
  }

  return /** @type {chrome.cookies.SetDetails} */ (/** @type {unknown} */ (details));
}

/**
 * Builds the argument for `chrome.cookies.remove`.
 *
 * @param {{
 *   name: string;
 *   domain: string;
 *   path?: string | undefined;
 *   secure?: boolean | undefined;
 *   storeId?: string | undefined;
 *   partitionKey?: CookiePartitionKey | null | undefined;
 * }} cookie
 * @returns {chrome.cookies.CookieDetails}
 */
export function buildCookieRemoveDetails(cookie) {
  /** @type {Record<string, unknown>} */
  const details = {
    url: deriveCookieUrl(cookie),
    name: cookie.name
  };
  if (typeof cookie.storeId === 'string' && cookie.storeId) {
    details.storeId = cookie.storeId;
  }
  const partitionKey = normalizePartitionKey(cookie.partitionKey);
  if (partitionKey) {
    details.partitionKey = partitionKey;
  }
  return /** @type {chrome.cookies.CookieDetails} */ (/** @type {unknown} */ (details));
}

/**
 * Human label for Chrome's SameSite value.
 *
 * @param {string | null | undefined} sameSite
 * @returns {string}
 */
export function formatSameSite(sameSite) {
  if (sameSite === 'no_restriction') return 'None';
  if (sameSite === 'strict') return 'Strict';
  if (sameSite === 'lax') return 'Lax';
  return 'Unspecified';
}

/**
 * @param {chrome.cookies.Cookie[]} cookies
 * @param {Record<string, boolean>} pinnedCookies
 * @returns {chrome.cookies.Cookie[]}
 */
export function sortCookiesByPinned(cookies, pinnedCookies) {
  return [...cookies].sort((a, b) => {
    const aIsPinned = isCookiePinned(pinnedCookies, a);
    const bIsPinned = isCookiePinned(pinnedCookies, b);

    if (aIsPinned && !bIsPinned) return -1;
    if (!aIsPinned && bIsPinned) return 1;

    const domainA = a.domain || '';
    const domainB = b.domain || '';
    const domainCompare = domainA.localeCompare(domainB);
    if (domainCompare !== 0) return domainCompare;

    return a.name.localeCompare(b.name);
  });
}

/**
 * @param {chrome.cookies.Cookie[]} cookies
 * @returns {Record<string, chrome.cookies.Cookie[]>}
 */
export function groupCookiesByDomain(cookies) {
  return cookies.reduce((acc, cookie) => {
    const domain = cookie.domain || 'Unknown Domain';
    if (!acc[domain]) {
      acc[domain] = [];
    }

    acc[domain].push(cookie);
    return acc;
  }, /** @type {Record<string, chrome.cookies.Cookie[]>} */ ({}));
}

/**
 * @param {{domain: string; path?: string | undefined; secure?: boolean | undefined}} cookie
 * @returns {string}
 */
export function deriveCookieUrl(cookie) {
  if (!cookie || !cookie.domain) {
    throw new Error('Cannot derive URL without cookie domain.');
  }

  const scheme = cookie.secure ? 'https://' : 'http://';
  const cleanDomain = cookie.domain.startsWith('.') ? cookie.domain.substring(1) : cookie.domain;
  const cleanPath = cookie.path && cookie.path.startsWith('/') ? cookie.path : `/${cookie.path || ''}`;

  if (cleanDomain.includes('://')) {
    throw new Error(`Invalid domain format for URL derivation: ${cookie.domain}`);
  }

  return `${scheme}${cleanDomain}${cleanPath}`;
}

/**
 * @param {string} dateString
 * @returns {number | null | 'invalid'}
 */
export function parseDateToUnixSeconds(dateString) {
  if (!dateString) {
    return null;
  }

  try {
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) {
      return 'invalid';
    }

    return Math.floor(date.getTime() / 1000);
  } catch {
    return 'invalid';
  }
}

/**
 * @param {{
 *  cookies: chrome.cookies.Cookie[];
 *  activeTab: 'current' | 'all';
 *  currentDomain: string;
 *  searchTerm: string;
 * }} params
 * @returns {chrome.cookies.Cookie[]}
 */
export function filterCookiesForActiveView({ cookies, activeTab, currentDomain, searchTerm }) {
  const normalizedSearch = searchTerm.toLowerCase().trim();

  const scoped =
    activeTab === 'current'
      ? cookies.filter((cookie) => isCookieInCurrentDomain(cookie, currentDomain))
      : [...cookies];

  if (normalizedSearch === '') {
    return scoped;
  }

  return scoped.filter((cookie) => cookieMatchesSearch(cookie, normalizedSearch));
}

/**
 * Same fields are searched in every view: name, value, domain, path and the
 * partition's top-level site.
 *
 * @param {chrome.cookies.Cookie} cookie
 * @param {string} normalizedSearch lower-cased, trimmed search term
 * @returns {boolean}
 */
export function cookieMatchesSearch(cookie, normalizedSearch) {
  const fields = [
    cookie.name,
    cookie.value,
    cookie.domain,
    cookie.path,
    getCookiePartitionSite(cookie)
  ];
  return fields.some(
    (field) => typeof field === 'string' && field.toLowerCase().includes(normalizedSearch)
  );
}
