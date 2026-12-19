import { parseFlag } from './flags';
import { parseQuery } from './query';
import { getCookieIdentityKey, isCookiePinned } from '../../app/cookie-data.js';
import { isCookieInCurrentDomain } from '../../app/domain-context.js';
import { evaluateCookiePolicies } from '../../app/policy-checks.js';
import { registrableDomain } from '../services/permissions';
import { createSelector } from '../core/store';
import type { Cookie } from '../services/cookies';
import type { StorageEntry } from '../services/page-storage';
import { isStorageScope, type AppState, type CookieFilter } from './app-state';

/** Cookies in scope for the current site (or every site), before filters. */
export const selectScopedCookies = createSelector(
  (s: AppState) => [s.cookies, s.siteMode, s.tab.domain] as const,
  (cookies, siteMode, domain): Cookie[] =>
    siteMode === 'all'
      ? cookies
      : cookies.filter((cookie) => isCookieInCurrentDomain(cookie, domain))
);

const issueCache = new WeakMap<Cookie, string[]>();
/** Warning codes for a cookie (see app/policy-checks.js), cached per record. */
export function policyIssues(cookie: Cookie): string[] {
  let cached = issueCache.get(cookie);
  if (cached === undefined) {
    cached = evaluateCookiePolicies(cookie).map((warning) => warning.code);
    issueCache.set(cookie, cached);
  }
  return cached;
}

export function hasPolicyIssue(cookie: Cookie): boolean {
  return policyIssues(cookie).length > 0;
}

function matchesFilter(
  cookie: Cookie,
  filter: CookieFilter,
  pins: Record<string, boolean>
): boolean {
  switch (filter) {
    case 'pinned':
      return isCookiePinned(pins, cookie);
    case 'session':
      return cookie.session || !cookie.expirationDate;
    case 'issues':
      return hasPolicyIssue(cookie);
    case 'partitioned':
      return Boolean(cookie.partitionKey?.topLevelSite);
    default:
      return true;
  }
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * The list the user sees: scope → search → filter, pinned first. One site
 * sorts by name; all sites groups by host (ignoring the leading dot).
 */
export const selectVisibleCookies = createSelector(
  (s: AppState) => [selectScopedCookies(s), s.search, s.filter, s.cookiePins, s.siteMode] as const,
  (cookies, search, filter, pins, siteMode): Cookie[] => {
    const query = search.trim() ? parseQuery(search) : null;
    const nowMs = Date.now();
    const filtered = cookies.filter(
      (cookie) =>
        (!query || query.matchCookie(cookie, nowMs)) && matchesFilter(cookie, filter, pins)
    );
    const pinned = new Map(filtered.map((cookie) => [cookie, isCookiePinned(pins, cookie)]));
    const host = (cookie: Cookie) => cookie.domain.replace(/^\./, '');
    return filtered.sort(
      (a, b) =>
        Number(pinned.get(b)) - Number(pinned.get(a)) ||
        (siteMode === 'all' ? collator.compare(host(a), host(b)) : 0) ||
        collator.compare(a.name, b.name) ||
        collator.compare(a.domain, b.domain)
    );
  }
);

/** The site a cookie belongs to: its registrable domain (api.github.com → github.com). */
export function siteOfCookie(cookie: Pick<Cookie, 'domain'>): string {
  return registrableDomain(cookie.domain.replace(/^\./, '').toLowerCase());
}

export interface CookieGroup {
  site: string;
  /** Visible cookies (after search and filter), in list order. */
  cookies: Cookie[];
  /** All of this site's cookies, before search and filter. */
  total: number;
  /** Visible cookies with a warning. */
  warnings: number;
  /** The site of the active tab. */
  current: boolean;
}

/** All sites view: visible cookies grouped by site. The current site leads. */
export const selectCookieGroups = createSelector(
  (s: AppState) =>
    [
      selectVisibleCookies(s),
      selectScopedCookies(s),
      s.tab.domain,
      s.settings.siteSort,
      s.cookiePins
    ] as const,
  (visible, scoped, domain, sort, pins): CookieGroup[] => {
    const totals = new Map<string, number>();
    for (const cookie of scoped) {
      const site = siteOfCookie(cookie);
      totals.set(site, (totals.get(site) ?? 0) + 1);
    }
    const currentSite = registrableDomain(domain.toLowerCase());
    const groups = new Map<string, CookieGroup>();
    for (const cookie of visible) {
      const site = siteOfCookie(cookie);
      let group = groups.get(site);
      if (!group) {
        group = {
          site,
          cookies: [],
          total: totals.get(site) ?? 0,
          warnings: 0,
          current: site === currentSite
        };
        groups.set(site, group);
      }
      group.cookies.push(cookie);
      if (hasPolicyIssue(cookie)) group.warnings += 1;
    }
    for (const group of groups.values()) {
      // Within a site: pinned first, then by name (the flat order sorts by host first).
      group.cookies.sort(
        (a, b) =>
          Number(isCookiePinned(pins, b)) - Number(isCookiePinned(pins, a)) ||
          collator.compare(a.name, b.name) ||
          collator.compare(a.domain, b.domain)
      );
    }
    return [...groups.values()].sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        (sort === 'count' ? b.cookies.length - a.cookies.length : 0) ||
        collator.compare(a.site, b.site)
    );
  }
);

/** Number of distinct sites among the cookies in scope. */
export const selectSiteCount = createSelector(
  (s: AppState) => [selectScopedCookies(s)] as const,
  (cookies): number => new Set(cookies.map(siteOfCookie)).size
);

export const selectFilterCounts = createSelector(
  (s: AppState) => [selectScopedCookies(s), s.cookiePins] as const,
  (cookies, pins): Record<CookieFilter, number> => {
    const counts: Record<CookieFilter, number> = {
      all: cookies.length,
      pinned: 0,
      session: 0,
      issues: 0,
      partitioned: 0
    };
    for (const cookie of cookies) {
      if (matchesFilter(cookie, 'pinned', pins)) counts.pinned += 1;
      if (matchesFilter(cookie, 'session', pins)) counts.session += 1;
      if (matchesFilter(cookie, 'issues', pins)) counts.issues += 1;
      if (matchesFilter(cookie, 'partitioned', pins)) counts.partitioned += 1;
    }
    return counts;
  }
);

export function storagePinKey(area: string, origin: string, key: string): string {
  // Same format as earlier versions, so migrated pins keep working.
  return `${area}:${origin}:${key}`;
}

export const selectVisibleStorage = createSelector(
  (s: AppState) =>
    [s.storage.entries, s.storage.area, s.storage.origin, s.search, s.storagePins] as const,
  (entries, area, origin, search, pins): StorageEntry[] => {
    const query = search.trim() ? parseQuery(search) : null;
    const isPinned = (entry: StorageEntry) =>
      Boolean(pins[storagePinKey(area ?? '', origin, entry.key)]);
    return entries
      .filter((entry) => !query || query.matchEntry(entry))
      .sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || a.key.localeCompare(b.key));
  }
);

export function selectSelectedCookie(state: AppState): Cookie | null {
  if (state.scope !== 'cookies' || state.selectedId === null) return null;
  return state.cookies.find((cookie) => getCookieIdentityKey(cookie) === state.selectedId) ?? null;
}

export function selectSelectedStorageEntry(state: AppState): StorageEntry | null {
  // '' is a real storage key, so test for null, not falsiness.
  if (!isStorageScope(state.scope) || state.selectedId === null) return null;
  return state.storage.entries.find((entry) => entry.key === state.selectedId) ?? null;
}

/** Pinned cookies in view with an on/off value, for the toggle strip. */
export const selectCookieFlags = createSelector(
  (s: AppState) => [selectScopedCookies(s), s.cookiePins] as const,
  (cookies, pins): Cookie[] =>
    cookies
      .filter((cookie) => isCookiePinned(pins, cookie) && parseFlag(cookie.value) !== null)
      .sort((a, b) => a.name.localeCompare(b.name) || a.domain.localeCompare(b.domain))
);

/** Pinned storage keys with an on/off value, for the toggle strip. */
export const selectStorageFlags = createSelector(
  (s: AppState) => [s.storage.entries, s.storage.area, s.storage.origin, s.storagePins] as const,
  (entries, area, origin, pins): StorageEntry[] =>
    entries
      .filter(
        (entry) =>
          Boolean(pins[storagePinKey(area ?? '', origin, entry.key)]) &&
          parseFlag(entry.value) !== null
      )
      .sort((a, b) => a.key.localeCompare(b.key))
);

/** The parsed search, for chips, errors and suggestions. */
export const selectQuery = createSelector(
  (s: AppState) => [s.search] as const,
  (search) => parseQuery(search)
);

/** Sites in the cookie jar, for `site:` suggestions. */
export const selectAllSites = createSelector(
  (s: AppState) => [s.cookies] as const,
  (cookies): string[] => [...new Set(cookies.map(siteOfCookie))].sort()
);
