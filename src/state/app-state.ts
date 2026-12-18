import type { Cookie } from '../services/cookies';
import type { FrameStorage, StorageArea, StorageEntry } from '../services/page-storage';
import type { ProfileRecord, Settings, UndoEntry } from '../services/persistence';
import type { ActiveTab } from '../services/tabs';

export type Scope = 'cookies' | StorageArea;
export type SiteMode = 'site' | 'all';
export type CookieFilter = 'all' | 'pinned' | 'session' | 'issues' | 'partitioned';
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface Notice {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
  /** When set, the toast offers Undo for this entry. */
  undoId?: string;
}

export interface StorageState {
  area: StorageArea | null;
  origin: string;
  entries: StorageEntry[];
  /** Other frames' storage (iframes), when read with allFrames. */
  frames: FrameStorage[];
  status: LoadStatus;
  error: string | null;
}

export interface AppState {
  ready: boolean;
  tab: ActiveTab;

  cookies: Cookie[];
  cookiesStatus: LoadStatus;
  cookiesError: string | null;
  /** Identity key → time it last changed, for the "just changed" highlight. */
  changedAt: Record<string, number>;

  storage: StorageState;

  scope: Scope;
  siteMode: SiteMode;
  search: string;
  filter: CookieFilter;
  /** Cookie identity key or storage key of the open detail view. */
  selectedId: string | null;

  cookiePins: Record<string, boolean>;
  storagePins: Record<string, boolean>;
  profiles: ProfileRecord[];
  settings: Settings;
  undo: UndoEntry[];

  notice: Notice | null;
}

export const EMPTY_TAB: ActiveTab = {
  id: null,
  url: '',
  domain: 'N/A',
  origin: '',
  isWebPage: false,
  incognito: false,
  cookieStoreId: null
};

export function createInitialState(): AppState {
  return {
    ready: false,
    tab: EMPTY_TAB,
    cookies: [],
    cookiesStatus: 'idle',
    cookiesError: null,
    changedAt: {},
    storage: { area: null, origin: '', entries: [], frames: [], status: 'idle', error: null },
    scope: 'cookies',
    siteMode: 'site',
    search: '',
    filter: 'all',
    selectedId: null,
    cookiePins: {},
    storagePins: {},
    profiles: [],
    settings: { mask: false },
    undo: [],
    notice: null
  };
}
