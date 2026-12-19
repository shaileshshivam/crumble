/**
 * Durable extension state.
 *
 * - chrome.storage.local: pins, profiles, settings. Shared by every panel
 *   window and readable by the service worker (unlike page localStorage).
 * - chrome.storage.session: undo snapshots. They hold full cookie values,
 *   so they stay in memory and disappear when the browser closes.
 *
 * Older versions kept everything in the panel's localStorage; `migrateLegacy`
 * copies it across once and then removes the old keys.
 */

import { isProfileRecord } from '../../app/profile-store.js';
import { isDeleteSnapshot } from '../../app/delete-snapshot.js';
import type { CookieRecord } from './cookies';

export type ProfileRecord = ReturnType<
  typeof import('../../app/profile-store.js').createProfileRecord
>;

export type SiteSort = 'name' | 'count';

export interface Settings {
  mask: boolean;
  /** All sites view: group cookies under their site. */
  groupBySite: boolean;
  /** All sites view: order of site groups (the current site always leads). */
  siteSort: SiteSort;
  /** Row spacing. */
  density: Density;
  /** How many Activity entries to keep. */
  timelineSize: TimelineSize;
  /** Offer "Reload page" after changes that reach the open page. */
  reloadPrompt: boolean;
}

export type Density = 'comfortable' | 'compact';
export const TIMELINE_SIZES = [100, 500, 2000] as const;
export type TimelineSize = (typeof TIMELINE_SIZES)[number];

export const DEFAULT_SETTINGS: Settings = {
  mask: false,
  groupBySite: true,
  siteSort: 'name',
  density: 'comfortable',
  timelineSize: 500,
  reloadPrompt: true
};

export interface UndoEntry {
  id: string;
  /** Shown in the toast, e.g. `Deleted "sid"` or `Deleted 12 cookies`. */
  label: string;
  createdAt: string;
  /** Cookies to write back (deleted ones, or the previous version of edited ones). */
  restore: CookieRecord[];
  /** Cookies to remove on undo (created by the operation being undone). */
  remove: CookieRecord[];
  /** Web Storage changes to revert, valid while the same tab is open. */
  storage?: StorageUndo | StorageUndo[];
}

export interface StorageUndo {
  tabId: number;
  area: 'localStorage' | 'sessionStorage';
  set: Array<{ key: string; value: string }>;
  remove: string[];
}

export interface PersistedState {
  cookiePins: Record<string, boolean>;
  /** Identity key → the version the cookie is locked at. */
  cookieLocks: Record<string, CookieRecord>;
  storagePins: Record<string, boolean>;
  profiles: ProfileRecord[];
  settings: Settings;
  undo: UndoEntry[];
}

export interface StorageAreaApi {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export interface LegacyStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

export const KEYS = {
  cookiePins: 'crumble.pins.cookies',
  cookieLocks: 'crumble.locks.cookies',
  storagePins: 'crumble.pins.storage',
  profiles: 'crumble.profiles',
  settings: 'crumble.settings',
  undo: 'crumble.undo',
  migrated: 'crumble.migrated'
} as const;

export const LEGACY_KEYS = {
  cookiePins: 'pinnedCookies',
  storagePins: 'pinnedStorageEntries',
  profiles: 'cookieSnatcher.profiles.v1',
  snapshot: 'cookieSnatcher.lastDeleteSnapshot',
  mask: 'cookieSnatcher.redactionEnabled'
} as const;

export const MAX_UNDO = 10;

export const DEFAULT_STATE: PersistedState = {
  cookiePins: {},
  cookieLocks: {},
  storagePins: {},
  profiles: [],
  settings: DEFAULT_SETTINGS,
  undo: []
};

export interface Persistence {
  load(): Promise<PersistedState>;
  saveCookiePins(pins: Record<string, boolean>): Promise<void>;
  saveCookieLocks(locks: Record<string, CookieRecord>): Promise<void>;
  saveStoragePins(pins: Record<string, boolean>): Promise<void>;
  saveProfiles(profiles: ProfileRecord[]): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  saveUndo(undo: UndoEntry[]): Promise<void>;
}

export function createPersistence(
  local: StorageAreaApi,
  session: StorageAreaApi | null
): Persistence {
  // Without storage.session (very old Chrome), undo lives only in memory.
  const undoArea = session;

  return {
    async load() {
      const [stored, sessionStored] = await Promise.all([
        local.get([
          KEYS.cookiePins,
          KEYS.cookieLocks,
          KEYS.storagePins,
          KEYS.profiles,
          KEYS.settings
        ]),
        undoArea ? undoArea.get([KEYS.undo]) : Promise.resolve({} as Record<string, unknown>)
      ]);
      return {
        cookiePins: asBooleanRecord(stored[KEYS.cookiePins]),
        cookieLocks: asLockRecord(stored[KEYS.cookieLocks]),
        storagePins: asBooleanRecord(stored[KEYS.storagePins]),
        profiles: Array.isArray(stored[KEYS.profiles])
          ? (stored[KEYS.profiles] as unknown[]).filter(isProfileRecord)
          : [],
        settings: asSettings(stored[KEYS.settings]),
        undo: Array.isArray(sessionStored[KEYS.undo])
          ? (sessionStored[KEYS.undo] as unknown[]).filter(isUndoEntry)
          : []
      };
    },
    saveCookiePins: (pins) => local.set({ [KEYS.cookiePins]: pins }),
    saveCookieLocks: (locks) => local.set({ [KEYS.cookieLocks]: locks }),
    saveStoragePins: (pins) => local.set({ [KEYS.storagePins]: pins }),
    saveProfiles: (profiles) => local.set({ [KEYS.profiles]: profiles }),
    saveSettings: (settings) => local.set({ [KEYS.settings]: settings }),
    saveUndo: async (undo) => {
      if (undoArea) await undoArea.set({ [KEYS.undo]: undo.slice(0, MAX_UNDO) });
    }
  };
}

/**
 * Copies legacy localStorage data into chrome.storage once. Existing new
 * data wins; legacy keys are removed only after the copy succeeds.
 */
export async function migrateLegacy(
  legacy: LegacyStorage,
  local: StorageAreaApi,
  session: StorageAreaApi | null
): Promise<{ migrated: boolean }> {
  const marker = await local.get([
    KEYS.migrated,
    KEYS.cookiePins,
    KEYS.storagePins,
    KEYS.profiles,
    KEYS.settings
  ]);
  if (marker[KEYS.migrated]) return { migrated: false };

  const readJson = (key: string): unknown => {
    try {
      const raw = legacy.getItem(key);
      return raw ? JSON.parse(raw) : undefined;
    } catch {
      return undefined;
    }
  };

  const items: Record<string, unknown> = { [KEYS.migrated]: true };
  const legacyCookiePins = asBooleanRecord(readJson(LEGACY_KEYS.cookiePins));
  const legacyStoragePins = asBooleanRecord(readJson(LEGACY_KEYS.storagePins));
  const legacyProfiles = readJson(LEGACY_KEYS.profiles);

  if (!marker[KEYS.cookiePins] && Object.keys(legacyCookiePins).length)
    items[KEYS.cookiePins] = legacyCookiePins;
  if (!marker[KEYS.storagePins] && Object.keys(legacyStoragePins).length)
    items[KEYS.storagePins] = legacyStoragePins;
  if (!marker[KEYS.profiles] && Array.isArray(legacyProfiles)) {
    const valid = legacyProfiles.filter(isProfileRecord);
    if (valid.length) items[KEYS.profiles] = valid;
  }
  if (!marker[KEYS.settings] && legacy.getItem(LEGACY_KEYS.mask) !== null) {
    items[KEYS.settings] = { mask: legacy.getItem(LEGACY_KEYS.mask) === 'true' };
  }

  await local.set(items);

  const snapshot = readJson(LEGACY_KEYS.snapshot);
  if (session && isDeleteSnapshot(snapshot) && snapshot.cookies.length) {
    const entry: UndoEntry = {
      id: `legacy-${snapshot.createdAt}`,
      label: `Deleted ${snapshot.count} cookie${snapshot.count === 1 ? '' : 's'}`,
      createdAt: snapshot.createdAt,
      restore: snapshot.cookies as CookieRecord[],
      remove: []
    };
    await session.set({ [KEYS.undo]: [entry] });
  }

  Object.values(LEGACY_KEYS).forEach((key) => {
    try {
      legacy.removeItem(key);
    } catch {
      /* ignore */
    }
  });

  return { migrated: true };
}

function asBooleanRecord(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, boolean> = {};
  for (const [key, flag] of Object.entries(value as Record<string, unknown>)) {
    if (flag === true) out[key] = true;
  }
  return out;
}

function asSettings(value: unknown): Settings {
  const candidate = value && typeof value === 'object' ? (value as Partial<Settings>) : {};
  return {
    mask: candidate.mask === true,
    groupBySite: candidate.groupBySite !== false,
    siteSort: candidate.siteSort === 'count' ? 'count' : 'name',
    density: candidate.density === 'compact' ? 'compact' : 'comfortable',
    timelineSize: (TIMELINE_SIZES as readonly number[]).includes(candidate.timelineSize as number)
      ? (candidate.timelineSize as TimelineSize)
      : DEFAULT_SETTINGS.timelineSize,
    reloadPrompt: candidate.reloadPrompt !== false
  };
}

function isUndoEntry(value: unknown): value is UndoEntry {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<UndoEntry>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.label === 'string' &&
    Array.isArray(candidate.restore) &&
    Array.isArray(candidate.remove)
  );
}

/** Locked cookies: identity key → a record with at least name, value and domain. */
function asLockRecord(value: unknown): Record<string, CookieRecord> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const locks: Record<string, CookieRecord> = {};
  for (const [key, record] of Object.entries(value as Record<string, unknown>)) {
    const r = record as Partial<CookieRecord> | null;
    if (
      r &&
      typeof r.name === 'string' &&
      typeof r.value === 'string' &&
      typeof r.domain === 'string'
    )
      locks[key] = r as CookieRecord;
  }
  return locks;
}
