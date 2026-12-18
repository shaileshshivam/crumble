/**
 * Live storage updates for the tab the panel is showing.
 *
 * A small watcher is injected into that tab's top frame (in the extension's
 * isolated world, like every other storage read) only while its Local or
 * Session list is open. It compares the page's storage once a second, and
 * on `storage` events, and sends a bare "this area changed" signal over a
 * port. The panel then re-reads the storage itself; no values travel over
 * the port, and page scripts can't see or forge it.
 *
 * The watcher stops when its port closes: the panel closes, moves to
 * another tab, or leaves the storage lists. Nothing is registered with the
 * browser, so nothing runs on pages the panel isn't showing.
 */

import type { StorageArea } from './page-storage';

export const WATCH_PORT = 'crumble.storage-watch';
const MARKER = '__crumbleStorageWatch';

/** Runs in the page. Must be self-contained. Returns whether it's watching. */
export function pageStorageWatcher(portName: string, marker: string): boolean {
  const scope = globalThis as unknown as Record<string, unknown>;
  if (scope[marker]) return true;
  const read = (storage: Storage) => {
    try {
      const entries: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null) entries.push(JSON.stringify([key, storage.getItem(key)]));
      }
      return entries.sort().join('\n');
    } catch {
      return '';
    }
  };
  let port: chrome.runtime.Port;
  try {
    port = chrome.runtime.connect({ name: portName });
  } catch {
    return false;
  }
  const areas = { localStorage: window.localStorage, sessionStorage: window.sessionStorage };
  const last: Record<string, string> = {};
  for (const [area, storage] of Object.entries(areas)) last[area] = read(storage);
  let timer = 0;
  const check = () => {
    let size = 0;
    for (const [area, storage] of Object.entries(areas)) {
      const now = read(storage);
      size += now.length;
      if (now !== last[area]) {
        last[area] = now;
        try {
          port.postMessage({ area });
        } catch {
          stop();
          return;
        }
      }
    }
    // Big storage is compared less often.
    clearTimeout(timer);
    timer = setTimeout(check, size > 512 * 1024 ? 5000 : 1000) as unknown as number;
  };
  const onStorage = () => check();
  function stop() {
    clearTimeout(timer);
    removeEventListener('storage', onStorage);
    delete scope[marker];
  }
  port.onDisconnect.addListener(stop);
  addEventListener('storage', onStorage);
  scope[marker] = true;
  timer = setTimeout(check, 1000) as unknown as number;
  return true;
}

export interface WatchScriptingApi {
  executeScript(
    injection: chrome.scripting.ScriptInjection<[string, string], boolean>
  ): Promise<Array<chrome.scripting.InjectionResult<boolean>>>;
}

export interface WatchRuntimeApi {
  onConnect: {
    addListener(listener: (port: chrome.runtime.Port) => void): void;
  };
}

export interface StorageWatchService {
  /** Starts watching a tab (and stops watching any other). Never throws. */
  watch(tabId: number): Promise<void>;
  /** Stops watching. */
  stop(): void;
  onChange(listener: (tabId: number, area: StorageArea) => void): () => void;
}

export function createStorageWatchService(
  scripting: WatchScriptingApi,
  runtime: WatchRuntimeApi
): StorageWatchService {
  let watched: number | null = null;
  let port: chrome.runtime.Port | null = null;
  const listeners = new Set<(tabId: number, area: StorageArea) => void>();

  runtime.onConnect.addListener((incoming) => {
    if (incoming.name !== WATCH_PORT) return;
    const tabId = incoming.sender?.tab?.id;
    // Another panel's tab, a subframe, or a tab this panel left: not ours.
    if (tabId === undefined || tabId !== watched || incoming.sender?.frameId !== 0) {
      incoming.disconnect();
      return;
    }
    port?.disconnect();
    port = incoming;
    incoming.onDisconnect.addListener(() => {
      if (port !== incoming) return;
      port = null;
      // The page went away (navigation or reload) while still watched:
      // its storage may differ, and the new page needs a watcher.
      if (watched === tabId) {
        for (const listener of listeners) {
          listener(tabId, 'localStorage');
          listener(tabId, 'sessionStorage');
        }
        retry = setTimeout(() => {
          if (watched === tabId && !port) void inject(tabId);
        }, 800);
      }
    });
    incoming.onMessage.addListener((message: unknown) => {
      const area = (message as { area?: unknown } | null)?.area;
      if (area !== 'localStorage' && area !== 'sessionStorage') return;
      for (const listener of listeners) listener(tabId, area);
    });
  });

  let retry: ReturnType<typeof setTimeout> | undefined;

  const inject = async (tabId: number) => {
    try {
      await scripting.executeScript({
        target: { tabId, frameIds: [0] },
        func: pageStorageWatcher,
        args: [WATCH_PORT, MARKER]
      });
    } catch {
      // Live updates are a convenience; manual refresh still works.
    }
  };

  const stop = () => {
    clearTimeout(retry);
    watched = null;
    port?.disconnect();
    port = null;
  };

  return {
    async watch(tabId) {
      if (watched === tabId && port) return;
      stop();
      watched = tabId;
      await inject(tabId);
    },
    stop,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
