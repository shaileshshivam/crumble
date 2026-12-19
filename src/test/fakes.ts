/**
 * In-memory stand-ins for the Chrome APIs, shared by service, controller
 * and UI tests. The cookie jar follows Chrome's rules closely enough to
 * catch identity bugs: host-only vs domain cookies, partitions, overwrite
 * events.
 */

import { getCookieIdentityKey } from '../../app/cookie-data.js';
import type { CookiesApi } from '../services/cookies';
import type { ScriptingApi, StorageEntry } from '../services/page-storage';
import type { StorageAreaApi } from '../services/persistence';
import type { TabsApi } from '../services/tabs';

type Cookie = chrome.cookies.Cookie;
type Listener = (info: chrome.cookies.CookieChangeInfo) => void;

export function makeCookie(partial: Partial<Cookie> & { name: string; domain: string }): Cookie {
  const hostOnly = partial.hostOnly ?? !partial.domain.startsWith('.');
  return {
    value: '',
    path: '/',
    secure: false,
    httpOnly: false,
    sameSite: 'lax',
    session: partial.expirationDate === undefined,
    storeId: '0',
    hostOnly,
    ...partial
  } as Cookie;
}

export function createFakeCookies(
  initial: Cookie[] = [],
  options: { partitionSupport?: boolean } = {}
) {
  const jar = new Map<string, Cookie>();
  initial.forEach((cookie) => jar.set(getCookieIdentityKey(cookie), cookie));
  const listeners = new Set<Listener>();
  const calls = {
    set: [] as chrome.cookies.SetDetails[],
    remove: [] as chrome.cookies.CookieDetails[]
  };
  let rejectNextSet = false;
  const emit = (info: chrome.cookies.CookieChangeInfo) =>
    listeners.forEach((listener) => listener(info));

  const api: CookiesApi = {
    async getAll(details) {
      const all = [...jar.values()].filter(
        (cookie) => !details.storeId || cookie.storeId === details.storeId
      );
      if ('partitionKey' in details) {
        if (options.partitionSupport === false) throw new Error('partitionKey unsupported');
        return all.filter((cookie) => cookie.partitionKey);
      }
      return all.filter((cookie) => !cookie.partitionKey);
    },
    async set(details) {
      calls.set.push(details);
      if (rejectNextSet) {
        rejectNextSet = false;
        return null;
      }
      const host = new URL(details.url).hostname;
      const hostOnly = !details.domain;
      const cookie = makeCookie({
        name: details.name ?? '',
        value: details.value ?? '',
        domain: hostOnly
          ? host
          : details.domain!.startsWith('.')
            ? details.domain!
            : `.${details.domain}`,
        path: details.path ?? '/',
        secure: Boolean(details.secure),
        httpOnly: Boolean(details.httpOnly),
        sameSite: (details.sameSite ?? 'unspecified') as chrome.cookies.SameSiteStatus,
        hostOnly,
        storeId: details.storeId ?? '0',
        ...(details.expirationDate !== undefined
          ? { expirationDate: details.expirationDate, session: false }
          : { session: true }),
        ...(details.partitionKey ? { partitionKey: details.partitionKey } : {})
      });
      const key = getCookieIdentityKey(cookie);
      const previous = jar.get(key);
      if (previous)
        emit({
          removed: true,
          cookie: previous,
          cause: 'overwrite'
        } as chrome.cookies.CookieChangeInfo);
      jar.set(key, cookie);
      emit({ removed: false, cookie, cause: 'explicit' } as chrome.cookies.CookieChangeInfo);
      return cookie;
    },
    async remove(details) {
      calls.remove.push(details);
      const host = new URL(details.url).hostname;
      const path = new URL(details.url).pathname || '/';
      const site = details.partitionKey?.topLevelSite;
      const match = [...jar.entries()].find(
        ([, cookie]) =>
          cookie.name === details.name &&
          cookie.domain.replace(/^\./, '') === host &&
          cookie.path === path &&
          (cookie.partitionKey?.topLevelSite ?? undefined) === site &&
          (!details.storeId || cookie.storeId === details.storeId)
      );
      if (!match) return null;
      jar.delete(match[0]);
      emit({
        removed: true,
        cookie: match[1],
        cause: 'explicit'
      } as chrome.cookies.CookieChangeInfo);
      return details;
    },
    async getAllCookieStores() {
      return [{ id: '0', tabIds: [1] }];
    },
    onChanged: {
      addListener: (cb) => listeners.add(cb),
      removeListener: (cb) => listeners.delete(cb)
    }
  };

  return {
    api,
    jar,
    calls,
    list: () => [...jar.values()],
    find: (name: string) => [...jar.values()].filter((cookie) => cookie.name === name),
    rejectNextSet: () => (rejectNextSet = true),
    /** Simulates a page setting a cookie (fires onChanged). */
    external: (cookie: Cookie) => {
      jar.set(getCookieIdentityKey(cookie), cookie);
      emit({ removed: false, cookie, cause: 'explicit' } as chrome.cookies.CookieChangeInfo);
    },
    /** Simulates the browser or page removing a cookie, with Chrome's cause. */
    externalRemove: (cookie: Cookie, cause: string = 'explicit') => {
      jar.delete(getCookieIdentityKey(cookie));
      emit({ removed: true, cookie, cause } as chrome.cookies.CookieChangeInfo);
    },
    listenerCount: () => listeners.size
  };
}

/** Runs the injected storage function against in-memory per-frame stores. */
export function createFakeScripting(
  frames: Record<
    number,
    { origin: string; local?: StorageEntry[]; session?: StorageEntry[]; error?: string }
  >
) {
  const stores = new Map<
    number,
    { origin: string; local: Map<string, string>; session: Map<string, string>; error?: string }
  >();
  for (const [id, frame] of Object.entries(frames)) {
    stores.set(Number(id), {
      origin: frame.origin,
      local: new Map((frame.local ?? []).map((entry) => [entry.key, entry.value])),
      session: new Map((frame.session ?? []).map((entry) => [entry.key, entry.value])),
      ...(frame.error ? { error: frame.error } : {})
    });
  }
  let failWith: string | null = null;

  const api: ScriptingApi = {
    async executeScript(injection) {
      if (failWith) throw new Error(failWith);
      const target = injection.target;
      const ids = target.frameIds ?? (target.allFrames ? [...stores.keys()] : [0]);
      const [operation] = (injection as { args?: unknown[] }).args as [
        Parameters<typeof import('../services/page-storage').pageStorageOperation>[0]
      ];
      return ids.map((frameId) => {
        const store = stores.get(frameId)!;
        if (store.error)
          return {
            frameId,
            documentId: '',
            result: { ok: false, origin: store.origin, error: store.error }
          };
        const map = operation.area === 'sessionStorage' ? store.session : store.local;
        switch (operation.op) {
          case 'read':
            return {
              frameId,
              documentId: '',
              result: {
                ok: true,
                origin: store.origin,
                entries: [...map].map(([key, value]) => ({ key, value }))
              }
            };
          case 'set':
            map.set(operation.key, operation.value);
            break;
          case 'remove':
            map.delete(operation.key);
            break;
          case 'clear':
            map.clear();
            break;
        }
        return { frameId, documentId: '', result: { ok: true, origin: store.origin } };
      }) as Array<chrome.scripting.InjectionResult<never>>;
    }
  };

  return {
    api,
    local: (frameId = 0) => Object.fromEntries(stores.get(frameId)!.local),
    session: (frameId = 0) => Object.fromEntries(stores.get(frameId)!.session),
    /** A page script changing its own storage. */
    pageSet: (area: 'local' | 'session', key: string, value: string | null, frameId = 0) => {
      const map = stores.get(frameId)![area];
      if (value === null) map.delete(key);
      else map.set(key, value);
    },
    failWith: (message: string | null) => (failWith = message)
  };
}

/** Storage watch that tests trigger by hand. */
export function createFakeStorageWatch() {
  const listeners = new Set<(tabId: number, area: 'localStorage' | 'sessionStorage') => void>();
  const state = { watched: null as number | null, watchCalls: 0 };
  return {
    state,
    service: {
      async watch(tabId: number) {
        state.watched = tabId;
        state.watchCalls += 1;
      },
      stop() {
        state.watched = null;
      },
      onChange(listener: (tabId: number, area: 'localStorage' | 'sessionStorage') => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }
    },
    trigger(tabId: number, area: 'localStorage' | 'sessionStorage') {
      for (const listener of listeners) listener(tabId, area);
    }
  };
}

export function createMemoryArea(
  initial: Record<string, unknown> = {}
): StorageAreaApi & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(initial);
  return {
    data,
    async get(keys) {
      return Object.fromEntries(
        keys.filter((key) => key in data).map((key) => [key, structuredClone(data[key])])
      );
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
    async remove(keys) {
      keys.forEach((key) => delete data[key]);
    }
  };
}

export function createFakeTabs(tab: Partial<chrome.tabs.Tab> = {}) {
  let current = {
    id: 1,
    url: 'https://app.example.com/home',
    active: true,
    incognito: false,
    ...tab
  } as chrome.tabs.Tab;
  const activated = new Set<(info: chrome.tabs.OnActivatedInfo) => void>();
  const updated = new Set<
    (id: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => void
  >();
  const reloads: number[] = [];
  const api: TabsApi = {
    async query() {
      return [current];
    },
    async reload(tabId) {
      reloads.push(tabId);
    },
    onActivated: {
      addListener: (cb) => activated.add(cb),
      removeListener: (cb) => activated.delete(cb)
    },
    onUpdated: { addListener: (cb) => updated.add(cb), removeListener: (cb) => updated.delete(cb) }
  };
  return {
    api,
    /** Tab ids passed to reload(), in order. */
    reloads,
    navigate(url: string) {
      current = { ...current, url };
      updated.forEach((cb) =>
        cb(current.id!, { status: 'complete', url } as chrome.tabs.OnUpdatedInfo, current)
      );
    },
    activate(next: Partial<chrome.tabs.Tab>) {
      current = { ...current, ...next };
      activated.forEach((cb) => cb({ tabId: current.id!, windowId: 1 }));
    }
  };
}

/** Runs queued animation-frame callbacks immediately (for batching tests). */
export const immediate = (flush: () => void) => flush();

/** chrome.permissions with a mutable grant list. */
export function createFakePermissions(
  initial: string[] = [],
  options: { userAccepts?: boolean } = {}
) {
  const granted = new Set(initial);
  const listeners = new Set<() => void>();
  const matches = (pattern: string) => granted.has('<all_urls>') || granted.has(pattern);
  const requests: string[][] = [];
  return {
    granted,
    requests,
    api: {
      contains: async (p: chrome.permissions.Permissions) => (p.origins ?? []).every(matches),
      request: async (p: chrome.permissions.Permissions) => {
        requests.push(p.origins ?? []);
        if (options.userAccepts === false) return false;
        (p.origins ?? []).forEach((origin) => granted.add(origin));
        listeners.forEach((listener) => listener());
        return true;
      },
      onAdded: {
        addListener: (cb: () => void) => listeners.add(cb),
        removeListener: (cb: () => void) => listeners.delete(cb)
      },
      onRemoved: {
        addListener: (cb: () => void) => listeners.add(cb),
        removeListener: (cb: () => void) => listeners.delete(cb)
      }
    }
  };
}
