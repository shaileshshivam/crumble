import { parseCurrentDomainContext, canEditCurrentDomain } from '../../app/domain-context.js';

export interface ActiveTab {
  id: number | null;
  url: string;
  /** Hostname, or a label such as "chrome" / "Local File" for non-web pages. */
  domain: string;
  origin: string;
  /** Whether cookies and storage can be read and written for this page. */
  isWebPage: boolean;
  incognito: boolean;
  /** The cookie store this tab uses (differs in incognito windows). */
  cookieStoreId: string | null;
}

export interface TabsApi {
  query(query: chrome.tabs.QueryInfo): Promise<chrome.tabs.Tab[]>;
  reload(tabId: number): Promise<void>;
  onActivated: {
    addListener(cb: (info: chrome.tabs.OnActivatedInfo) => void): void;
    removeListener(cb: (info: chrome.tabs.OnActivatedInfo) => void): void;
  };
  onUpdated: {
    addListener(
      cb: (tabId: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => void
    ): void;
    removeListener(
      cb: (tabId: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => void
    ): void;
  };
}

export interface WindowsApi {
  WINDOW_ID_NONE: number;
  onFocusChanged: {
    addListener(cb: (windowId: number) => void): void;
    removeListener(cb: (windowId: number) => void): void;
  };
}

export interface TabService {
  getActiveTab(): Promise<ActiveTab>;
  /** Reloads a tab so the page picks up cookie and storage changes. */
  reload(tabId: number): Promise<void>;
  /** Fires when the user switches tab or window, or the active tab navigates. */
  onActiveTabChanged(listener: () => void): () => void;
}

export function describeTab(
  tab: chrome.tabs.Tab | null,
  cookieStoreId: string | null = null
): ActiveTab {
  const { domain, tabUrl } = parseCurrentDomainContext(tab);
  let origin = '';
  try {
    origin = tabUrl ? new URL(tabUrl).origin : '';
  } catch {
    origin = '';
  }
  return {
    id: tab && typeof tab.id === 'number' ? tab.id : null,
    url: tabUrl,
    domain,
    origin: origin === 'null' ? '' : origin,
    isWebPage: canEditCurrentDomain(domain),
    incognito: Boolean(tab?.incognito),
    cookieStoreId
  };
}

export function createTabService(
  tabs: TabsApi,
  windows: WindowsApi | undefined,
  resolveStoreId: (tab: chrome.tabs.Tab) => Promise<string | null> = async () => null
): TabService {
  return {
    reload: (tabId) => tabs.reload(tabId),
    async getActiveTab() {
      const [tab] = await tabs.query({ active: true, currentWindow: true });
      if (!tab) return describeTab(null);
      return describeTab(tab, await resolveStoreId(tab));
    },

    onActiveTabChanged(listener) {
      const onActivated = () => listener();
      const onUpdated = (_id: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
        if (!tab.active) return;
        if (info.status === 'complete' || typeof info.url === 'string') listener();
      };
      const onFocus = (windowId: number) => {
        if (windows && windowId !== windows.WINDOW_ID_NONE) listener();
      };

      tabs.onActivated.addListener(onActivated);
      tabs.onUpdated.addListener(onUpdated);
      windows?.onFocusChanged.addListener(onFocus);
      return () => {
        tabs.onActivated.removeListener(onActivated);
        tabs.onUpdated.removeListener(onUpdated);
        windows?.onFocusChanged.removeListener(onFocus);
      };
    }
  };
}

/** Maps a tab to its cookie store via chrome.cookies.getAllCookieStores. */
export function createStoreIdResolver(getStores: () => Promise<chrome.cookies.CookieStore[]>) {
  return async (tab: chrome.tabs.Tab): Promise<string | null> => {
    if (typeof tab.id !== 'number') return null;
    try {
      const stores = await getStores();
      return stores.find((store) => store.tabIds.includes(tab.id as number))?.id ?? null;
    } catch {
      return null;
    }
  };
}

/**
 * A tab service fixed to one tab (`index.html?tab=<id>`): for opening the
 * panel in a full tab next to the page it inspects, and for end-to-end tests.
 */
export function createPinnedTabService(
  tabId: number,
  tabs: TabsApi & { get(tabId: number): Promise<chrome.tabs.Tab> },
  resolveStoreId: (tab: chrome.tabs.Tab) => Promise<string | null> = async () => null
): TabService {
  return {
    reload: (tabId) => tabs.reload(tabId),
    async getActiveTab() {
      try {
        const tab = await tabs.get(tabId);
        return describeTab(tab, await resolveStoreId(tab));
      } catch {
        return describeTab(null);
      }
    },
    onActiveTabChanged(listener) {
      const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
        if (id === tabId && (info.status === 'complete' || typeof info.url === 'string'))
          listener();
      };
      tabs.onUpdated.addListener(onUpdated);
      return () => tabs.onUpdated.removeListener(onUpdated);
    }
  };
}

/** Reads `?tab=<id>` from the panel URL. */
export function pinnedTabIdFrom(search: string): number | null {
  const value = new URLSearchParams(search).get('tab');
  return value && /^\d+$/.test(value) ? Number(value) : null;
}
