import { isCookiePinned } from '../../app/cookie-data.js';
import type { Cookie } from '../services/cookies';
import type { StorageEntry } from '../services/page-storage';
import { registrableDomain } from '../services/permissions';
import { siteOfCookie, storagePinKey } from './selectors';

/**
 * Fresh visit: everything the site stored here (its cookies and the open
 * page's localStorage and sessionStorage), as if visiting for the first time.
 * Log out: the site's session cookies only, the ones a browser restart would
 * clear. Chosen by attributes, never by guessing from names.
 */
export type ResetPreset = 'fresh' | 'logout';

export interface ResetPlan {
  preset: ResetPreset;
  site: string;
  origin: string;
  cookies: Cookie[];
  localStorage: StorageEntry[];
  sessionStorage: StorageEntry[];
  /** Left alone because they're pinned (when keeping pinned items). */
  kept: number;
  /** The tab the storage was read from: sessionStorage belongs to one tab. */
  tabId?: number;
}

export const isSessionCookie = (cookie: Cookie) => cookie.session || !cookie.expirationDate;

export function planReset(input: {
  preset: ResetPreset;
  site: string;
  origin: string;
  cookies: Cookie[];
  localStorage: StorageEntry[];
  sessionStorage: StorageEntry[];
  keepPinned: boolean;
  cookiePins: Record<string, boolean>;
  storagePins: Record<string, boolean>;
}): ResetPlan {
  let kept = 0;
  const keepCookie = (cookie: Cookie) => {
    const pinned = input.keepPinned && isCookiePinned(input.cookiePins, cookie);
    if (pinned) kept += 1;
    return pinned;
  };
  // A fresh visit also clears what embeds keep partitioned under this site
  // (their cookies only exist because of visits here).
  const partitionedHere = (cookie: Cookie) => {
    const top = cookie.partitionKey?.topLevelSite;
    if (!top) return false;
    try {
      return registrableDomain(new URL(top).hostname) === input.site;
    } catch {
      return false;
    }
  };
  const cookies = input.cookies.filter(
    (cookie) =>
      (input.preset === 'fresh'
        ? siteOfCookie(cookie) === input.site || partitionedHere(cookie)
        : siteOfCookie(cookie) === input.site && isSessionCookie(cookie)) && !keepCookie(cookie)
  );
  const storage = (area: 'localStorage' | 'sessionStorage', entries: StorageEntry[]) =>
    input.preset === 'logout'
      ? []
      : entries.filter((entry) => {
          const pinned =
            input.keepPinned &&
            Boolean(input.storagePins[storagePinKey(area, input.origin, entry.key)]);
          if (pinned) kept += 1;
          return !pinned;
        });
  return {
    preset: input.preset,
    site: input.site,
    origin: input.origin,
    cookies,
    localStorage: storage('localStorage', input.localStorage),
    sessionStorage: storage('sessionStorage', input.sessionStorage),
    kept
  };
}

export const planSize = (plan: ResetPlan) =>
  plan.cookies.length + plan.localStorage.length + plan.sessionStorage.length;
