import {
  buildCookieRemoveDetails,
  buildCookieSetDetails,
  getCookieIdentityKey
} from '../../app/cookie-data.js';

export type Cookie = chrome.cookies.Cookie;

/** A cookie-shaped record, e.g. from the edit form, an import or a profile. */
export interface CookieRecord {
  name: string;
  value: string;
  domain: string;
  path?: string | undefined;
  secure?: boolean | undefined;
  httpOnly?: boolean | undefined;
  sameSite?: string | null | undefined;
  expirationDate?: number | undefined;
  storeId?: string | undefined;
  hostOnly?: boolean | undefined;
  partitionKey?:
    | { topLevelSite?: string | undefined; hasCrossSiteAncestor?: boolean | undefined }
    | null
    | undefined;
}

export interface CookieChange {
  removed: boolean;
  cookie: Cookie;
  cause: string;
}

/** The subset of the chrome.cookies API the service needs (fakeable). */
export interface CookiesApi {
  getAll(details: chrome.cookies.GetAllDetails): Promise<Cookie[]>;
  set(details: chrome.cookies.SetDetails): Promise<Cookie | null>;
  remove(details: chrome.cookies.CookieDetails): Promise<chrome.cookies.CookieDetails | null>;
  getAllCookieStores(): Promise<chrome.cookies.CookieStore[]>;
  onChanged: {
    addListener(callback: (info: chrome.cookies.CookieChangeInfo) => void): void;
    removeListener(callback: (info: chrome.cookies.CookieChangeInfo) => void): void;
  };
}

export interface CookieService {
  /** Every cookie in the store, partitioned (CHIPS) cookies included. */
  getAll(storeId?: string): Promise<Cookie[]>;
  /** Writes a cookie; host-only and partition are preserved. Throws on failure. */
  set(record: CookieRecord): Promise<Cookie>;
  /** Removes a cookie by its full identity. Throws on failure. */
  remove(cookie: CookieRecord): Promise<void>;
  getStores(): Promise<chrome.cookies.CookieStore[]>;
  /**
   * Subscribes to cookie changes. Events are batched per animation frame
   * (a page setting 30 cookies triggers one update), and `overwrite`
   * removals are dropped because the matching insertion follows.
   */
  onChanged(listener: (changes: CookieChange[]) => void): () => void;
}

export class CookieOperationError extends Error {
  constructor(
    message: string,
    readonly cookieName: string
  ) {
    super(message);
    this.name = 'CookieOperationError';
  }
}

export function createCookieService(
  api: CookiesApi,
  lastError: () => string | undefined = () => chrome.runtime?.lastError?.message,
  schedule: (flush: () => void) => void = defaultSchedule
): CookieService {
  return {
    async getAll(storeId) {
      const base: chrome.cookies.GetAllDetails = storeId ? { storeId } : {};
      const [unpartitioned, partitioned] = await Promise.all([
        api.getAll(base),
        // Chrome 119+: an empty partitionKey returns cookies from all partitions.
        Promise.resolve()
          .then(() => api.getAll({ ...base, partitionKey: {} } as chrome.cookies.GetAllDetails))
          .catch(() => [] as Cookie[])
      ]);
      return mergeCookies(unpartitioned, partitioned);
    },

    async set(record) {
      const details = buildCookieSetDetails(record);
      const result = await api.set(details);
      if (!result) {
        throw new CookieOperationError(
          lastError() ?? 'The browser rejected this cookie. Check the domain, path and flags.',
          record.name
        );
      }
      return result;
    },

    async remove(cookie) {
      const result = await api.remove(buildCookieRemoveDetails(cookie));
      if (!result) {
        throw new CookieOperationError(
          lastError() ?? 'The cookie could not be removed.',
          cookie.name
        );
      }
    },

    getStores() {
      return api.getAllCookieStores();
    },

    onChanged(listener) {
      let pending: CookieChange[] = [];
      let scheduled = false;
      let active = true;

      const handler = (info: chrome.cookies.CookieChangeInfo) => {
        if (info.removed && info.cause === 'overwrite') return;
        pending.push({ removed: info.removed, cookie: info.cookie, cause: info.cause });
        if (scheduled) return;
        scheduled = true;
        schedule(() => {
          scheduled = false;
          if (!active) return;
          const batch = pending;
          pending = [];
          listener(batch);
        });
      };

      api.onChanged.addListener(handler);
      return () => {
        active = false;
        api.onChanged.removeListener(handler);
      };
    }
  };
}

export function mergeCookies(primary: Cookie[], secondary: Cookie[]): Cookie[] {
  const seen = new Set<string>();
  const merged: Cookie[] = [];
  for (const cookie of [...primary, ...secondary]) {
    const key = getCookieIdentityKey(cookie);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(cookie);
  }
  return merged;
}

/**
 * Applies a batch of changes to a cookie list, keyed by full identity.
 * Returns the new list and the identity keys that were added or updated.
 */
export function applyCookieChanges(
  cookies: Cookie[],
  changes: CookieChange[]
): { cookies: Cookie[]; touched: string[] } {
  const byKey = new Map(cookies.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
  const touched: string[] = [];
  for (const change of changes) {
    const key = getCookieIdentityKey(change.cookie);
    if (change.removed) {
      byKey.delete(key);
    } else {
      byKey.set(key, change.cookie);
      touched.push(key);
    }
  }
  return { cookies: [...byKey.values()], touched };
}

function defaultSchedule(flush: () => void) {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
  else setTimeout(flush, 16);
}
