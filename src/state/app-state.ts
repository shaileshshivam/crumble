import type { Cookie, CookieRecord } from '../services/cookies';
import type { FrameStorage, StorageArea, StorageEntry } from '../services/page-storage';
import type { CacheEntry, CacheInfo, DbInfo, DbRecord, DbStoreInfo } from '../services/site-data';
import {
  DEFAULT_SETTINGS,
  type ProfileRecord,
  type Settings,
  type UndoEntry
} from '../services/persistence';
import type { SiteAccess } from '../services/permissions';
import type { ActiveTab } from '../services/tabs';
import type { TimelineEntry } from './timeline';
import type { ResetPreset } from './reset';
import type { RecordingResult, Snapshot } from './recording';

/** The panel's tabs: cookies, the two web storage areas, and site data. */
export type Scope = 'cookies' | StorageArea | 'siteData';

export const isStorageScope = (scope: Scope): scope is StorageArea =>
  scope === 'localStorage' || scope === 'sessionStorage';

/** A step into site data, below the overview of databases and caches. */
export type SiteDataStep =
  | { kind: 'store'; db: string; store: DbStoreInfo }
  | { kind: 'record'; db: string; store: DbStoreInfo; record: DbRecord }
  | { kind: 'cache'; cache: CacheInfo }
  | { kind: 'entry'; cache: CacheInfo; entry: CacheEntry };

export type SiteDataKind = 'idb' | 'cache';

/** IndexedDB and Cache Storage of the page's origin (read-only). */
export interface SiteDataState {
  status: LoadStatus;
  origin: string;
  databases: DbInfo[];
  caches: CacheInfo[];
  /** Why databases or caches couldn't be read; the other may still show. */
  dbError: string | null;
  cacheError: string | null;
  /** Which list the overview shows: IndexedDB first. */
  kind: SiteDataKind;
  /** Where the user is: empty for the overview. */
  path: SiteDataStep[];
  /** Bumped on every read, so open views read again too. */
  revision: number;
}
export type SiteMode = 'site' | 'all';
export type CookieFilter = 'all' | 'pinned' | 'session' | 'issues' | 'partitioned';
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface Notice {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
  /** When set, the toast offers Undo for this entry. */
  undoId?: string;
  /** The change reaches the inspected page: offer to reload it. */
  reload?: boolean;
}

/** The sheet or dialog on top of the list, if any. */
export type Overlay =
  | { kind: 'cookie-editor'; cookie: Cookie | null }
  | { kind: 'storage-editor'; key: string | null }
  | { kind: 'confirm-delete'; title: string; cookies: Cookie[] }
  | { kind: 'confirm-delete-storage'; keys: string[] }
  | { kind: 'import' }
  | { kind: 'profiles' }
  | { kind: 'palette' }
  | { kind: 'timeline' }
  | { kind: 'settings' }
  | { kind: 'recording' }
  | { kind: 'send-check' }
  | { kind: 'sizes' }
  | { kind: 'export'; cookies: Cookie[] }
  | { kind: 'reset'; preset: ResetPreset }
  | { kind: 'menu' };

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
  /** Host access for the current site; null until checked. */
  access: SiteAccess | null;

  cookies: Cookie[];
  cookiesStatus: LoadStatus;
  cookiesError: string | null;
  /** Identity key → time it last changed, for the "just changed" highlight. */
  changedAt: Record<string, number>;
  /** Storage keys the page changed recently, for a brief highlight. */
  storageChangedAt: Record<string, number>;
  /** Cookie changes seen while the panel is open, newest first. */
  timeline: TimelineEntry[];
  /** Highest timeline entry id the user has seen (for the "new" dot). */
  timelineSeenId: number;
  /** The "before" snapshot while recording. */
  recording: Snapshot | null;
  /** The last finished recording's comparison. */
  recordingResult: RecordingResult | null;

  storage: StorageState;
  siteData: SiteDataState;

  scope: Scope;
  siteMode: SiteMode;
  search: string;
  filter: CookieFilter;
  /** Cookie identity key or storage key of the open detail view. */
  selectedId: string | null;
  /** All sites view: sites the user collapsed (true) or expanded (false). */
  collapsedSites: Record<string, boolean>;

  cookiePins: Record<string, boolean>;
  /** Identity key → the version a cookie is locked at (enforced while open). */
  cookieLocks: Record<string, CookieRecord>;
  storagePins: Record<string, boolean>;
  profiles: ProfileRecord[];
  settings: Settings;
  undo: UndoEntry[];

  notice: Notice | null;
  overlay: Overlay | null;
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
    access: null,
    cookies: [],
    cookiesStatus: 'idle',
    cookiesError: null,
    changedAt: {},
    storageChangedAt: {},
    timeline: [],
    timelineSeenId: 0,
    recording: null,
    recordingResult: null,
    storage: { area: null, origin: '', entries: [], frames: [], status: 'idle', error: null },
    siteData: {
      status: 'idle',
      origin: '',
      databases: [],
      caches: [],
      dbError: null,
      cacheError: null,
      kind: 'idb',
      path: [],
      revision: 0
    },
    scope: 'cookies',
    siteMode: 'site',
    search: '',
    filter: 'all',
    selectedId: null,
    collapsedSites: {},
    cookiePins: {},
    cookieLocks: {},
    storagePins: {},
    profiles: [],
    settings: DEFAULT_SETTINGS,
    undo: [],
    notice: null,
    overlay: null
  };
}
