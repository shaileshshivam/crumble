import { createStorageWatchService } from '../services/storage-watch';
import { createSiteDataService } from '../services/site-data';
import { createStore } from '../core/store';
import { copyText } from '../lib/clipboard';
import { createCookieService } from '../services/cookies';
import { createPageStorageService, explainInjectionError } from '../services/page-storage';
import { createPermissionService } from '../services/permissions';
import { createPersistence, migrateLegacy } from '../services/persistence';
import {
  createPinnedTabService,
  createStoreIdResolver,
  createTabService,
  pinnedTabIdFrom
} from '../services/tabs';
import { createInitialState } from '../state/app-state';
import { createAppController, type Services } from '../state/controller';

/**
 * Saves JSON (or plain text) through chrome.downloads (Save As). Resolves true once the
 * file is written, false if the user cancels the dialog.
 */
export async function downloadJson(filename: string, data: unknown): Promise<boolean> {
  // Text formats (cookies.txt) are saved as-is; everything else as JSON.
  const blob =
    typeof data === 'string'
      ? new Blob([data], { type: 'text/plain' })
      : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  try {
    if (!chrome.downloads?.download) {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      return true;
    }
    const id = await chrome.downloads.download({ url, filename, saveAs: true });
    return await new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => finish(true), 120_000);
      function finish(result: boolean) {
        clearTimeout(timeout);
        chrome.downloads.onChanged.removeListener(onChanged);
        resolve(result);
      }
      function onChanged(delta: chrome.downloads.DownloadDelta) {
        if (delta.id !== id || !delta.state) return;
        if (delta.state.current === 'complete') finish(true);
        if (delta.state.current === 'interrupted') finish(false);
      }
      chrome.downloads.onChanged.addListener(onChanged);
    });
  } catch (error) {
    // Closing the Save As dialog rejects in some Chrome versions.
    if (error instanceof Error && /cancel/i.test(error.message)) return false;
    throw error;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export function createChromeServices(): Services {
  const cookies = createCookieService(chrome.cookies);
  const resolveStoreId = createStoreIdResolver(() => chrome.cookies.getAllCookieStores());
  const pinnedTabId = pinnedTabIdFrom(location.search);
  return {
    cookies,
    tabs:
      pinnedTabId === null
        ? createTabService(chrome.tabs, chrome.windows, resolveStoreId)
        : createPinnedTabService(pinnedTabId, chrome.tabs, resolveStoreId),
    pageStorage: createPageStorageService(chrome.scripting),
    storageWatch: createStorageWatchService(chrome.scripting, chrome.runtime),
    siteData: createSiteDataService(chrome.scripting, explainInjectionError),
    persistence: createPersistence(chrome.storage.local, chrome.storage.session ?? null),
    permissions: createPermissionService(chrome.permissions),
    download: downloadJson,
    copy: copyText
  };
}

/** Builds the store and controller, migrating old data first. */
export async function createApp(services: Services = createChromeServices()) {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await migrateLegacy(localStorage, chrome.storage.local, chrome.storage.session ?? null).catch(
      (error) => {
        console.warn('Crumble: could not migrate saved data.', error);
      }
    );
  }
  const store = createStore(createInitialState());
  const controller = createAppController(store, services);
  return { store, controller };
}
