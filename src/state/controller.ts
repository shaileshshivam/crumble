/**
 * Every user action in one place. Components call these methods; the
 * methods talk to services and update the store. Nothing here touches the
 * DOM, so the whole surface is testable with fake services.
 */

import {
  getCookieIdentityKey,
  isSameCookieIdentity,
  togglePinnedCookie,
  unpinCookie
} from '../../app/cookie-data.js';
import { createCookieImportPlan, mapCookiesForExport } from '../../app/cookie-transfer.js';
import { diffProfileState } from '../../app/profile-diff.js';
import { createProfileExportPayload, parseProfileImportPayload } from '../../app/profile-schema.js';
import { createProfileRecord } from '../../app/profile-store.js';
import {
  createStorageExportPayload,
  parseStorageImportPayload
} from '../../app/storage-transfer.js';
import { buildExportFilename } from '../../app/file-export.js';
import type { Store } from '../core/store';
import {
  applyCookieChanges,
  type Cookie,
  type CookieChange,
  type CookieRecord,
  type CookieService
} from '../services/cookies';
import type {
  FrameStorage,
  PageStorageService,
  StorageArea,
  StorageEntry
} from '../services/page-storage';
import {
  MAX_UNDO,
  type Persistence,
  type ProfileRecord,
  type StorageUndo,
  type UndoEntry
} from '../services/persistence';
import {
  grantedPermissions,
  registrableDomain,
  type PermissionService
} from '../services/permissions';
import type { TabService } from '../services/tabs';
import {
  isStorageScope,
  type AppState,
  type CookieFilter,
  type Notice,
  type Overlay,
  type Scope,
  type SiteDataKind,
  type SiteDataStep,
  type SiteMode
} from './app-state';
import { selectScopedCookies, siteOfCookie, storagePinKey } from './selectors';
import {
  toCookiesTxt,
  toPlaywrightState,
  toPuppeteerCookies,
  type ExportFormat
} from '../lib/cookie-formats';
import { planReset, type ResetPlan, type ResetPreset } from './reset';
import { parseFlag } from './flags';
import type { StorageWatchService } from '../services/storage-watch';
import type { CacheEntry, DbRecord, SiteDataService } from '../services/site-data';
import { appendTimeline, timelineEntries } from './timeline';
import {
  STORAGE_AREAS,
  compareSnapshots,
  storageDiffCount,
  type CookieDiff,
  type Snapshot
} from './recording';

export interface Services {
  cookies: CookieService;
  tabs: TabService;
  pageStorage: PageStorageService;
  persistence: Persistence;
  /** Optional host access; defaults to everything granted. */
  permissions?: PermissionService;
  /** Optional live updates for the open storage list. */
  storageWatch?: StorageWatchService;
  /** Read-only IndexedDB and Cache Storage. */
  siteData?: SiteDataService;
  /** Saves JSON to a file; resolves false when the user cancels. */
  download(filename: string, data: unknown): Promise<boolean>;
  copy(text: string): Promise<boolean>;
  now?: () => number;
}

export type ExportTarget = 'file' | 'clipboard';

export interface SaveOptions {
  /** Open the saved item (default true). Quick toggles leave the list as is. */
  select?: boolean;
  /** Replaces the default "Saved …" notice. */
  message?: string;
}

export interface ImportResult {
  imported: number;
  invalid: number;
  failed: number;
}

/** How long a changed row keeps its highlight. */
export const CHANGE_HIGHLIGHT_MS = 1600;
/** How long a write by Crumble is attributed to it when its change event arrives. */
const OWN_WRITE_MS = 3000;
/** A lock gives up if the site changes the cookie this often, so they never fight. */
const LOCK_WINDOW_MS = 10_000;
const LOCK_MAX_RESTORES = 5;

export type AppController = ReturnType<typeof createAppController>;

export function createAppController(store: Store<AppState>, services: Services) {
  const now = services.now ?? (() => Date.now());
  const permissions = services.permissions ?? grantedPermissions;
  const get = store.getState;
  const set = store.setState;
  let noticeSeq = 0;
  let cookieLoadSeq = 0;
  let storageLoadSeq = 0;
  let siteDataLoadSeq = 0;

  // ── notices ────────────────────────────────────────────────

  // Cookies Crumble itself just wrote, so their changes are tagged in the
  // timeline. Identity key → time after which the mark is stale.
  const ownWrites = new Map<string, number>();
  const markOwn = (cookie: CookieRecord) =>
    ownWrites.set(getCookieIdentityKey(cookie), now() + OWN_WRITE_MS);
  const isOwnWrite = (key: string) => {
    const until = ownWrites.get(key);
    if (until === undefined) return false;
    if (until < now()) {
      ownWrites.delete(key);
      return false;
    }
    return true;
  };
  // The version each cookie had before Crumble wrote it. The list refreshes
  // right after a write, often before the change event arrives, so the
  // timeline diffs against this instead of the refreshed list.
  const ownPrevious = new Map<string, { cookie: Cookie | null; until: number }>();
  const rememberPrevious = (record: CookieRecord) => {
    const key = getCookieIdentityKey(record);
    const existing = ownPrevious.get(key);
    if (existing && existing.until >= now()) return;
    ownPrevious.set(key, {
      cookie: get().cookies.find((cookie) => getCookieIdentityKey(cookie) === key) ?? null,
      until: now() + OWN_WRITE_MS
    });
  };
  const cookieWrites = {
    async set(record: CookieRecord) {
      markOwn(record);
      rememberPrevious(record);
      const written = await services.cookies.set(record);
      markOwn(written);
      rememberPrevious(written);
      return written;
    },
    async remove(cookie: CookieRecord) {
      markOwn(cookie);
      await services.cookies.remove(cookie);
    }
  };
  let timelineSeq = 0;
  // Lock enforcement: restore times per key, and restores whose change event
  // hasn't arrived yet (to label them in the timeline).
  const lockRestores = new Map<string, number[]>();
  const lockWriting = new Set<string>();

  function notify(
    text: string,
    tone: Notice['tone'] = 'info',
    options: { undoId?: string | undefined; reload?: boolean } = {}
  ) {
    noticeSeq += 1;
    set({
      notice: {
        id: noticeSeq,
        text,
        tone,
        ...(options.undoId ? { undoId: options.undoId } : {}),
        ...(options.reload && get().settings.reloadPrompt ? { reload: true } : {})
      }
    });
  }

  /**
   * Whether a change reaches the inspected page, so offering a reload makes
   * sense: its own storage, or cookies of its site (not other sites').
   */
  function touchesPage(cookies: Array<{ domain: string }>, storage = false): boolean {
    const { tab } = get();
    if (!tab.isWebPage || tab.id === null) return false;
    if (storage) return true;
    const site = registrableDomain(tab.domain.toLowerCase());
    return cookies.some((cookie) => siteOfCookie(cookie) === site);
  }

  /** Reloads the inspected tab so it picks up cookie and storage changes. */
  async function reloadPage() {
    const { tab } = get();
    dismissNotice();
    if (tab.id === null) return;
    await services.tabs.reload(tab.id);
  }

  function dismissNotice(id?: number) {
    const current = get().notice;
    if (current && (id === undefined || current.id === id)) set({ notice: null });
  }

  function fail(error: unknown, fallback: string) {
    notify(error instanceof Error && error.message ? error.message : fallback, 'error');
  }

  // ── loading ────────────────────────────────────────────────

  async function refreshAccess() {
    const access = await permissions.check(get().tab.url);
    set({ access });
    return access;
  }

  async function refreshTab() {
    const tab = await services.tabs.getActiveTab();
    const previous = get().tab;
    const storeChanged = previous.cookieStoreId !== tab.cookieStoreId;
    const siteChanged = previous.origin !== tab.origin || previous.id !== tab.id;
    set({
      tab,
      ...(siteChanged
        ? {
            selectedId: null,
            // Another page: its data has to be read again from the top.
            siteData: { ...get().siteData, status: 'idle' as const, path: [] }
          }
        : {})
    });
    if (siteChanged || get().access === null) await refreshAccess();
    if (storeChanged || get().cookiesStatus === 'idle') await refreshCookies();
    const scope = get().scope;
    if (siteChanged && isStorageScope(scope)) await loadStorage(scope);
    else if (siteChanged) services.storageWatch?.stop();
    if (siteChanged && scope === 'siteData') await loadSiteData();
  }

  async function refreshCookies() {
    const seq = ++cookieLoadSeq;
    set({ cookiesStatus: get().cookies.length ? 'ready' : 'loading', cookiesError: null });
    try {
      const cookies = await services.cookies.getAll(get().tab.cookieStoreId ?? undefined);
      if (seq !== cookieLoadSeq) return;
      set({ cookies, cookiesStatus: 'ready' });
    } catch (error) {
      if (seq !== cookieLoadSeq) return;
      set({
        cookiesStatus: 'error',
        cookiesError: error instanceof Error ? error.message : 'Cookies could not be read.'
      });
    }
  }

  let storageRefreshTimer: ReturnType<typeof setTimeout> | undefined;

  /** Coalesces bursts of page changes into one quiet re-read. */
  function scheduleStorageRefresh(area: StorageArea) {
    clearTimeout(storageRefreshTimer);
    storageRefreshTimer = setTimeout(() => void refreshStorageQuietly(area), 150);
  }

  /** Re-reads the open list without a loading state; flashes changed keys. */
  async function refreshStorageQuietly(area: StorageArea) {
    const { tab, storage } = get();
    if (tab.id === null || storage.area !== area || storage.status !== 'ready') return;
    const seq = ++storageLoadSeq;
    let frames: FrameStorage[];
    try {
      frames = await services.pageStorage.read(tab.id, area, { allFrames: true });
    } catch {
      return;
    }
    if (seq !== storageLoadSeq || get().storage.area !== area) return;
    const top = frames.find((frame) => frame.frameId === 0) ?? frames[0];
    if (!top || top.error) return;
    const before = new Map(get().storage.entries.map((entry) => [entry.key, entry.value]));
    const stamp = now();
    const storageChangedAt: Record<string, number> = {};
    for (const [key, time] of Object.entries(get().storageChangedAt)) {
      if (stamp - time < 5000) storageChangedAt[key] = time;
    }
    let changed = before.size !== top.entries.length;
    for (const entry of top.entries) {
      if (before.get(entry.key) !== entry.value) {
        storageChangedAt[entry.key] = stamp;
        changed = true;
      }
    }
    if (!changed) return;
    set({
      storage: {
        ...get().storage,
        origin: top.origin,
        entries: top.entries,
        frames: frames.filter((frame) => frame !== top && (frame.entries.length > 0 || frame.error))
      },
      storageChangedAt
    });
  }

  async function loadStorage(area: StorageArea) {
    const { tab } = get();
    const seq = ++storageLoadSeq;
    if (tab.id === null || !tab.isWebPage) {
      set({
        storage: {
          area,
          origin: tab.origin,
          entries: [],
          frames: [],
          status: 'error',
          error: 'Open a website to see its storage.'
        }
      });
      return;
    }
    set({ storage: { ...get().storage, area, status: 'loading', error: null } });
    try {
      const frames = await services.pageStorage.read(tab.id, area, { allFrames: true });
      if (seq !== storageLoadSeq) return;
      const top = frames.find((frame) => frame.frameId === 0) ?? frames[0];
      set({
        storage: {
          area,
          origin: top?.origin ?? tab.origin,
          entries: top?.entries ?? [],
          frames: frames.filter(
            (frame) => frame !== top && (frame.entries.length > 0 || frame.error)
          ),
          status: top?.error ? 'error' : 'ready',
          error: top?.error ?? null
        },
        storageChangedAt: {}
      });
      if (!top?.error) void services.storageWatch?.watch(tab.id);
    } catch (error) {
      if (seq !== storageLoadSeq) return;
      set({
        storage: {
          area,
          origin: tab.origin,
          entries: [],
          frames: [],
          status: 'error',
          error: error instanceof Error ? error.message : 'Storage could not be read.'
        }
      });
    }
  }

  /** Loads saved state, reads the tab and cookies, and starts live updates. */
  async function start(): Promise<() => void> {
    const persisted = await services.persistence.load();
    set({ ...persisted });
    await refreshTab();
    set({ ready: true });
    await safe.restoreLocksAtStart();

    const stopCookies = services.cookies.onChanged((changes) => {
      const storeId = get().tab.cookieStoreId;
      const relevant = storeId
        ? changes.filter((change) => change.cookie.storeId === storeId)
        : changes;
      if (!relevant.length) return;
      const before = get().cookies;
      const { cookies, touched } = applyCookieChanges(before, relevant);
      const stamp = now();
      const changedAt = { ...pruneChanged(get().changedAt, stamp) };
      touched.forEach((key) => (changedAt[key] = stamp));
      const known = new Map(before.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
      for (const change of relevant) {
        const key = getCookieIdentityKey(change.cookie);
        const remembered = ownPrevious.get(key);
        if (!remembered) continue;
        ownPrevious.delete(key);
        if (remembered.until < stamp) continue;
        if (remembered.cookie) known.set(key, remembered.cookie);
        else known.delete(key);
      }
      const entries = timelineEntries(relevant, known, stamp, timelineSeq + 1, isOwnWrite);
      timelineSeq += entries.length;
      for (const entry of entries) {
        const key = getCookieIdentityKey(entry.cookie);
        if (entry.byCrumble && lockWriting.delete(key)) entry.byLock = true;
      }
      set({
        cookies,
        changedAt,
        timeline: appendTimeline(get().timeline, entries, get().settings.timelineSize)
      });
      void safe.enforceLocks(relevant);
    });
    const stopTabs = services.tabs.onActiveTabChanged(() => {
      void safe.refreshTab();
    });
    const stopPermissions = permissions.onChanged(() => {
      void safe.afterAccessChange();
    });

    const stopWatch = services.storageWatch?.onChange((tabId, area) => {
      if (tabId === get().tab.id && get().storage.area === area && get().scope === area) {
        scheduleStorageRefresh(area);
      }
    });

    return () => {
      stopWatch?.();
      services.storageWatch?.stop();
      stopCookies();
      stopTabs();
      stopPermissions();
    };
  }

  async function afterAccessChange() {
    await refreshAccess();
    await refreshCookies();
    const area = get().storage.area;
    if (isStorageScope(get().scope) && area) await loadStorage(area);
    if (get().scope === 'siteData') await loadSiteData();
  }

  /** Asks Chrome for access to this site or all sites (needs a click). */
  async function requestAccess(scope: 'site' | 'all'): Promise<boolean> {
    const granted = await permissions.request(scope, get().tab.url);
    if (granted) {
      await afterAccessChange();
      notify(
        scope === 'all'
          ? 'Crumble can now read all sites.'
          : `Crumble can now read ${get().tab.domain}.`,
        'success'
      );
    }
    return granted;
  }

  // ── view state ─────────────────────────────────────────────

  function setScope(scope: Scope) {
    if (get().scope === scope) return;
    set({ scope, selectedId: null, search: '' });
    if (isStorageScope(scope)) void loadStorage(scope);
    else services.storageWatch?.stop();
    if (scope === 'siteData' && get().siteData.status !== 'ready') void loadSiteData();
  }

  const setSiteMode = (siteMode: SiteMode) => set({ siteMode, selectedId: null });
  const setSearch = (search: string) => set({ search });
  const setFilter = (filter: CookieFilter) => set({ filter });
  const select = (selectedId: string | null) => set({ selectedId });
  const open = (overlay: Overlay) => set({ overlay });
  const close = () => set({ overlay: null });

  // ── undo ───────────────────────────────────────────────────

  async function pushUndo(entry: Omit<UndoEntry, 'id' | 'createdAt'>): Promise<string> {
    const full: UndoEntry = {
      ...entry,
      id: `u${now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date(now()).toISOString()
    };
    const undo = [full, ...get().undo].slice(0, MAX_UNDO);
    set({ undo });
    await services.persistence.saveUndo(undo).catch(() => undefined);
    return full.id;
  }

  async function undo(id?: string) {
    const entry = id ? get().undo.find((item) => item.id === id) : get().undo[0];
    if (!entry) return;
    let failed = 0;
    // Undo moves locks with it, so restored versions aren't reverted.
    const locks = get().cookieLocks;
    const touched = [...entry.remove, ...entry.restore].filter(
      (cookie) => locks[getCookieIdentityKey(cookie)]
    );
    if (touched.length) {
      const next = { ...locks };
      for (const cookie of entry.remove) delete next[getCookieIdentityKey(cookie)];
      for (const cookie of entry.restore)
        if (locks[getCookieIdentityKey(cookie)]) next[getCookieIdentityKey(cookie)] = { ...cookie };
      await saveLocks(next);
    }
    for (const cookie of entry.remove) {
      await cookieWrites.remove(cookie).catch(() => (failed += 1));
    }
    for (const cookie of entry.restore) {
      await cookieWrites.set(cookie).catch(() => (failed += 1));
    }
    for (const storage of entry.storage ? [entry.storage].flat() : []) {
      const { tabId, area } = storage;
      try {
        for (const key of storage.remove) await services.pageStorage.remove(tabId, area, key);
        for (const item of storage.set)
          await services.pageStorage.set(tabId, area, item.key, item.value);
      } catch {
        failed += 1;
      }
      if (get().storage.area === area) await loadStorage(area);
    }
    const remaining = get().undo.filter((item) => item.id !== entry.id);
    set({ undo: remaining });
    await services.persistence.saveUndo(remaining).catch(() => undefined);
    await refreshCookies();
    if (failed)
      notify(
        `Undo finished with ${failed} item${failed === 1 ? '' : 's'} that couldn’t be restored.`,
        'error'
      );
    else
      notify('Undone.', 'success', {
        reload: touchesPage([...entry.restore, ...entry.remove], Boolean(entry.storage))
      });
  }

  // ── cookies ────────────────────────────────────────────────

  async function savePins(pins: Record<string, boolean>) {
    set({ cookiePins: pins });
    await services.persistence.saveCookiePins(pins).catch(() => undefined);
  }

  function toggleCookiePin(cookie: Cookie) {
    void savePins(togglePinnedCookie(get().cookiePins, cookie));
  }

  /**
   * Creates or updates a cookie. When the identity (name, domain, path,
   * partition) changes, the original is removed so editing never leaves a
   * duplicate behind, and its pin moves with it.
   */
  async function saveCookie(
    record: CookieRecord,
    original: Cookie | null,
    options: SaveOptions = {}
  ): Promise<boolean> {
    // A locked cookie edited in Crumble stays locked, at the new value. Move
    // the lock first, so its own change event isn't taken for the site's.
    const lockBefore = get().cookieLocks;
    if (original && lockBefore[getCookieIdentityKey(original)]) {
      const locks = { ...lockBefore };
      delete locks[getCookieIdentityKey(original)];
      locks[getCookieIdentityKey(record)] = { ...original, ...record };
      await saveLocks(locks);
    }
    try {
      const written = await cookieWrites.set(record);
      if (get().cookieLocks[getCookieIdentityKey(written)]) {
        await saveLocks({ ...get().cookieLocks, [getCookieIdentityKey(written)]: { ...written } });
      }
      const renamed = original !== null && !isSameCookieIdentity(original, written);
      if (renamed) {
        await cookieWrites.remove(original);
        const pins = get().cookiePins;
        if (pins[getCookieIdentityKey(original)] || pins[`${original.domain}:${original.name}`]) {
          await savePins({ ...unpinCookie(pins, original), [getCookieIdentityKey(written)]: true });
        }
      }
      const undoId = await pushUndo({
        label: original ? `Edited “${record.name}”` : `Added “${record.name}”`,
        restore: original ? [original] : [],
        remove: !original || renamed ? [written] : []
      });
      if (options.select !== false) set({ selectedId: getCookieIdentityKey(written) });
      await refreshCookies();
      notify(
        options.message ?? (original ? `Saved “${record.name}”.` : `Added “${record.name}”.`),
        'success',
        { undoId, reload: touchesPage([record]) }
      );
      return true;
    } catch (error) {
      if (lockBefore !== get().cookieLocks) await saveLocks(lockBefore);
      fail(error, 'The cookie could not be saved.');
      return false;
    }
  }

  async function deleteCookies(cookies: Cookie[], label?: string): Promise<number> {
    if (!cookies.length) return 0;
    // Deleting a locked cookie in Crumble ends its lock (first, so the
    // removal isn't put back).
    const lockedKeys = cookies
      .map((cookie) => getCookieIdentityKey(cookie))
      .filter((key) => get().cookieLocks[key]);
    if (lockedKeys.length) {
      const locks = { ...get().cookieLocks };
      for (const key of lockedKeys) delete locks[key];
      await saveLocks(locks);
    }
    const deleted: Cookie[] = [];
    for (const cookie of cookies) {
      try {
        await cookieWrites.remove(cookie);
        deleted.push(cookie);
      } catch {
        /* counted below */
      }
    }
    const failed = cookies.length - deleted.length;
    if (deleted.length) {
      const text =
        label ??
        (deleted.length === 1
          ? `Deleted “${deleted[0]!.name}”`
          : `Deleted ${deleted.length} cookies`);
      const undoId = await pushUndo({ label: text, restore: deleted, remove: [] });
      const selected = get().selectedId;
      if (selected && deleted.some((cookie) => getCookieIdentityKey(cookie) === selected))
        set({ selectedId: null });
      await refreshCookies();
      notify(
        failed ? `${text}. ${failed} couldn’t be deleted.` : `${text}.`,
        failed ? 'error' : 'success',
        { undoId, reload: touchesPage(deleted) }
      );
    } else {
      notify('Nothing could be deleted.', 'error');
    }
    return deleted.length;
  }

  /**
   * Imports cookies (any validated cookie JSON) and, for Playwright states,
   * the localStorage of the open page's origin. One undo covers both.
   */
  async function importCookies(
    payload: unknown,
    origins: Array<{ origin: string; entries: StorageEntry[] }> = []
  ): Promise<ImportResult> {
    const plan = createCookieImportPlan(payload, now());
    const created: CookieRecord[] = [];
    const overwritten: Cookie[] = [];
    let failed = 0;
    const existing = new Map(get().cookies.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
    for (const entry of plan.validEntries) {
      try {
        const written = await cookieWrites.set(entry);
        const previous = existing.get(getCookieIdentityKey(written));
        if (previous) overwritten.push(previous);
        else created.push(written);
      } catch {
        failed += 1;
      }
    }
    // localStorage can only be written to the page that's open.
    let storageUndo: StorageUndo | undefined;
    let storageWritten = 0;
    let otherOrigins = 0;
    const withEntries = origins.filter((origin) => origin.entries.length);
    if (withEntries.length) {
      const page = await readFrameQuietly('localStorage');
      const tabId = get().tab.id;
      const match = withEntries.find((origin) => page.origin && origin.origin === page.origin);
      otherOrigins = withEntries.length - (match ? 1 : 0);
      if (match && tabId !== null) {
        const before = new Map(page.entries.map((entry) => [entry.key, entry]));
        try {
          for (const entry of match.entries)
            await services.pageStorage.set(tabId, 'localStorage', entry.key, entry.value);
          storageWritten = match.entries.length;
          storageUndo = {
            tabId,
            area: 'localStorage',
            set: match.entries.flatMap((entry) => before.get(entry.key) ?? []),
            remove: match.entries
              .filter((entry) => !before.has(entry.key))
              .map((entry) => entry.key)
          };
        } catch {
          failed += 1;
        }
      }
    }

    const imported = created.length + overwritten.length;
    if (imported || storageWritten) {
      const undoId = await pushUndo({
        label: `Imported ${imported} cookies`,
        restore: overwritten,
        remove: created,
        ...(storageUndo ? { storage: storageUndo } : {})
      });
      await refreshCookies();
      if (storageUndo && get().storage.area === 'localStorage') await loadStorage('localStorage');
      const parts = [`Imported ${imported} cookie${imported === 1 ? '' : 's'}`];
      if (storageWritten)
        parts.push(`${storageWritten} localStorage item${storageWritten === 1 ? '' : 's'}`);
      const skipped = plan.invalidCount + failed;
      notify(
        `${parts.join(' and ')}${skipped ? `, skipped ${skipped}` : ''}.${
          otherOrigins
            ? ` localStorage for ${otherOrigins} other origin${otherOrigins === 1 ? '' : 's'} wasn’t imported; open that site and import again.`
            : ''
        }`,
        failed ? 'error' : 'success',
        { undoId, reload: touchesPage([...overwritten, ...created], Boolean(storageUndo)) }
      );
    } else {
      notify(plan.total ? 'No cookies could be imported.' : 'The file has no cookies.', 'error');
    }
    return { imported, invalid: plan.invalidCount, failed };
  }

  async function deliver(target: ExportTarget, payload: unknown, filename: string, what: string) {
    try {
      if (target === 'clipboard') {
        const ok = await services.copy(
          typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
        );
        notify(
          ok ? `Copied ${what}.` : 'The clipboard is not available.',
          ok ? 'success' : 'error'
        );
      } else {
        const saved = await services.download(filename, payload);
        if (saved) notify(`Saved ${what}.`, 'success');
      }
    } catch (error) {
      fail(error, 'Export failed.');
    }
  }

  /** Exports in a format other tools read. Playwright also gets this page's localStorage. */
  async function exportCookiesAs(format: ExportFormat, cookies: Cookie[], target: ExportTarget) {
    if (format === 'crumble') return exportCookies(cookies, target);
    const label = get().siteMode === 'site' ? get().tab.domain : 'all-sites';
    const what = `${cookies.length} cookie${cookies.length === 1 ? '' : 's'}`;
    if (format === 'cookies-txt') {
      return deliver(
        target,
        toCookiesTxt(cookies),
        buildExportFilename('cookies', label).replace(/\.json$/, '.txt'),
        `${what} as cookies.txt`
      );
    }
    if (format === 'puppeteer') {
      return deliver(
        target,
        toPuppeteerCookies(cookies),
        buildExportFilename('puppeteer', label),
        `${what} for Puppeteer`
      );
    }
    const page = get().siteMode === 'site' ? await readFrameQuietly('localStorage') : null;
    return deliver(
      target,
      toPlaywrightState(cookies, page?.origin ? [page] : []),
      buildExportFilename('storage-state', label),
      `${what}${page?.entries.length ? ' and localStorage' : ''} as Playwright storageState`
    );
  }

  function exportCookies(cookies: Cookie[], target: ExportTarget) {
    const label = get().siteMode === 'site' ? get().tab.domain : 'all-sites';
    return deliver(
      target,
      mapCookiesForExport(cookies),
      buildExportFilename('cookies', label),
      `${cookies.length} cookie${cookies.length === 1 ? '' : 's'}`
    );
  }

  // ── web storage ────────────────────────────────────────────

  function requireStorageTarget(): { tabId: number; area: StorageArea } | null {
    const { tab, storage } = get();
    if (tab.id === null || !storage.area) {
      notify('Open a website to edit its storage.', 'error');
      return null;
    }
    return { tabId: tab.id, area: storage.area };
  }

  async function saveStorageEntry(
    key: string,
    value: string,
    originalKey: string | null,
    options: SaveOptions = {}
  ): Promise<boolean> {
    const target = requireStorageTarget();
    if (!target) return false;
    const entries = get().storage.entries;
    const previous = entries.find((entry) => entry.key === (originalKey ?? key));
    const overwritten =
      originalKey !== key ? entries.find((entry) => entry.key === key) : undefined;
    try {
      await services.pageStorage.set(target.tabId, target.area, key, value);
      if (originalKey && originalKey !== key)
        await services.pageStorage.remove(target.tabId, target.area, originalKey);
      const restore = [previous, overwritten].filter((entry): entry is StorageEntry =>
        Boolean(entry)
      );
      const undoId = await pushUndo({
        label: previous ? `Edited “${key}”` : `Added “${key}”`,
        restore: [],
        remove: [],
        storage: {
          ...target,
          set: restore,
          remove: restore.some((entry) => entry.key === key) ? [] : [key]
        }
      });
      if (options.select !== false) set({ selectedId: key });
      await loadStorage(target.area);
      notify(options.message ?? `Saved “${key}”.`, 'success', {
        undoId,
        reload: touchesPage([], true)
      });
      return true;
    } catch (error) {
      fail(error, 'The value could not be saved.');
      return false;
    }
  }

  async function removeStorageEntries(keys: string[]) {
    const target = requireStorageTarget();
    if (!target || !keys.length) return;
    const entries = get().storage.entries.filter((entry) => keys.includes(entry.key));
    try {
      for (const key of keys) await services.pageStorage.remove(target.tabId, target.area, key);
      const text = keys.length === 1 ? `Deleted “${keys[0]}”` : `Deleted ${keys.length} items`;
      const undoId = await pushUndo({
        label: text,
        restore: [],
        remove: [],
        storage: { ...target, set: entries, remove: [] }
      });
      if (keys.includes(get().selectedId ?? '')) set({ selectedId: null });
      await loadStorage(target.area);
      notify(`${text}.`, 'success', { undoId, reload: touchesPage([], true) });
    } catch (error) {
      fail(error, 'The value could not be deleted.');
    }
  }

  function toggleStoragePin(key: string) {
    const { storage } = get();
    const pinKey = storagePinKey(storage.area ?? '', storage.origin, key);
    const pins = { ...get().storagePins };
    if (pins[pinKey]) delete pins[pinKey];
    else pins[pinKey] = true;
    set({ storagePins: pins });
    void services.persistence.saveStoragePins(pins).catch(() => undefined);
  }

  async function importStorage(payload: unknown) {
    const target = requireStorageTarget();
    if (!target) return;
    try {
      const incoming = parseStorageImportPayload(payload);
      const existing = new Map(get().storage.entries.map((entry) => [entry.key, entry]));
      for (const entry of incoming)
        await services.pageStorage.set(target.tabId, target.area, entry.key, entry.value);
      const undoId = await pushUndo({
        label: `Imported ${incoming.length} items`,
        restore: [],
        remove: [],
        storage: {
          ...target,
          set: incoming.flatMap((entry) => existing.get(entry.key) ?? []),
          remove: incoming.filter((entry) => !existing.has(entry.key)).map((entry) => entry.key)
        }
      });
      await loadStorage(target.area);
      notify(`Imported ${incoming.length} item${incoming.length === 1 ? '' : 's'}.`, 'success', {
        undoId,
        reload: touchesPage([], true)
      });
    } catch (error) {
      fail(error, 'Import failed.');
    }
  }

  function exportStorage(entries: StorageEntry[], target: ExportTarget) {
    const { storage } = get();
    if (!storage.area) return Promise.resolve();
    return deliver(
      target,
      createStorageExportPayload(entries, { storageArea: storage.area, origin: storage.origin }),
      buildExportFilename(storage.area, get().tab.domain),
      `${entries.length} item${entries.length === 1 ? '' : 's'}`
    );
  }

  // ── profiles ───────────────────────────────────────────────

  async function readAreaQuietly(area: StorageArea): Promise<StorageEntry[]> {
    const { tab } = get();
    if (tab.id === null || !tab.isWebPage) return [];
    try {
      const frames = await services.pageStorage.read(tab.id, area);
      return frames[0]?.entries ?? [];
    } catch {
      return [];
    }
  }

  async function currentProfileState() {
    const [localStorageEntries, sessionStorageEntries] = await Promise.all([
      readAreaQuietly('localStorage'),
      readAreaQuietly('sessionStorage')
    ]);
    return { cookies: selectScopedCookies(get()), localStorageEntries, sessionStorageEntries };
  }

  async function saveProfiles(profiles: ProfileRecord[]) {
    const sorted = [...profiles].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    set({ profiles: sorted });
    await services.persistence.saveProfiles(sorted);
  }

  function findProfileByName(name: string) {
    return (
      get().profiles.find((profile) => profile.name.toLowerCase() === name.trim().toLowerCase()) ??
      null
    );
  }

  /** Captures the current site's cookies and storage (or all sites' cookies). */
  async function saveProfile(name: string): Promise<ProfileRecord | null> {
    try {
      const existing = findProfileByName(name);
      const state = await currentProfileState();
      const record = createProfileRecord({
        ...(existing ? { id: existing.id, createdAt: existing.createdAt } : {}),
        name,
        ...state
      });
      await saveProfiles([record, ...get().profiles.filter((profile) => profile.id !== record.id)]);
      notify(`Saved profile “${record.name}” (${record.cookies.length} cookies).`, 'success');
      return record;
    } catch (error) {
      fail(error, 'The profile could not be saved.');
      return null;
    }
  }

  async function deleteProfile(id: string) {
    const profile = get().profiles.find((item) => item.id === id);
    await saveProfiles(get().profiles.filter((item) => item.id !== id));
    if (profile) notify(`Deleted profile “${profile.name}”.`, 'success');
  }

  /** Writes a profile's cookies (and storage, into the current tab). Undoable. */
  async function applyProfile(id: string) {
    const profile = get().profiles.find((item) => item.id === id);
    if (!profile) return;
    const plan = createCookieImportPlan(profile.cookies, now());
    const existing = new Map(get().cookies.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
    const created: CookieRecord[] = [];
    const overwritten: Cookie[] = [];
    let failed = plan.invalidCount;
    for (const entry of plan.validEntries) {
      try {
        const written = await cookieWrites.set(entry);
        const previous = existing.get(getCookieIdentityKey(written));
        if (previous) overwritten.push(previous);
        else created.push(written);
      } catch {
        failed += 1;
      }
    }

    let storageUndo: UndoEntry['storage'];
    const { tab } = get();
    if (tab.id !== null && tab.isWebPage && profile.localStorageEntries.length) {
      const before = await readAreaQuietly('localStorage');
      const beforeMap = new Map(before.map((entry) => [entry.key, entry]));
      try {
        for (const entry of profile.localStorageEntries)
          await services.pageStorage.set(tab.id, 'localStorage', entry.key, entry.value);
        storageUndo = {
          tabId: tab.id,
          area: 'localStorage',
          set: profile.localStorageEntries.flatMap((entry) => beforeMap.get(entry.key) ?? []),
          remove: profile.localStorageEntries
            .filter((entry) => !beforeMap.has(entry.key))
            .map((entry) => entry.key)
        };
      } catch {
        failed += 1;
      }
    }

    const undoId = await pushUndo({
      label: `Applied “${profile.name}”`,
      restore: overwritten,
      remove: created,
      ...(storageUndo ? { storage: storageUndo } : {})
    });
    await refreshCookies();
    if (get().storage.area) await loadStorage(get().storage.area as StorageArea);
    notify(
      `Applied “${profile.name}”${failed ? `, ${failed} item${failed === 1 ? '' : 's'} skipped` : ''}.`,
      failed ? 'error' : 'success',
      { undoId, reload: touchesPage([...overwritten, ...created], Boolean(storageUndo)) }
    );
  }

  async function importProfile(payload: unknown): Promise<ProfileRecord | null> {
    try {
      const { profile } = parseProfileImportPayload(payload);
      const existing = findProfileByName(profile.name);
      const record = existing
        ? { ...profile, id: existing.id, createdAt: existing.createdAt }
        : profile;
      await saveProfiles([record, ...get().profiles.filter((item) => item.id !== record.id)]);
      notify(`Imported profile “${record.name}”.`, 'success');
      return record;
    } catch (error) {
      fail(error, 'This file is not a Crumble profile.');
      return null;
    }
  }

  function exportProfile(id: string, target: ExportTarget) {
    const profile = get().profiles.find((item) => item.id === id);
    if (!profile) return Promise.resolve();
    return deliver(
      target,
      createProfileExportPayload(profile),
      buildExportFilename('profile', profile.name),
      `profile “${profile.name}”`
    );
  }

  async function diffProfile(id: string) {
    const profile = get().profiles.find((item) => item.id === id);
    if (!profile) return null;
    return diffProfileState(profile, await currentProfileState());
  }

  // ── record and compare ─────────────────────────────────────

  async function readFrameQuietly(
    area: StorageArea
  ): Promise<{ origin: string; entries: StorageEntry[] }> {
    const { tab } = get();
    if (tab.id === null || !tab.isWebPage) return { origin: '', entries: [] };
    try {
      const [frame] = await services.pageStorage.read(tab.id, area);
      return frame ? { origin: frame.origin, entries: frame.entries } : { origin: '', entries: [] };
    } catch {
      return { origin: '', entries: [] };
    }
  }

  async function takeSnapshot(): Promise<Snapshot> {
    await refreshCookies();
    const [local, session] = await Promise.all([
      readFrameQuietly('localStorage'),
      readFrameQuietly('sessionStorage')
    ]);
    const { tab } = get();
    return {
      at: now(),
      site: registrableDomain(tab.domain.toLowerCase()),
      tabId: tab.id,
      origin: local.origin && local.origin === session.origin ? local.origin : '',
      cookies: get().cookies,
      localStorage: local.entries,
      sessionStorage: session.entries
    };
  }

  /** Remembers cookies and page storage now, to compare against on stop. */
  async function startRecording() {
    const before = await takeSnapshot();
    set({ recording: before });
    notify('Recording. Use the site, then press Stop to see what changed.');
  }

  function cancelRecording() {
    set({ recording: null });
  }

  /** Compares now with the start, and opens the result. */
  async function stopRecording() {
    const before = get().recording;
    if (!before) return;
    const after = await takeSnapshot();
    set({
      recording: null,
      recordingResult: compareSnapshots(before, after),
      overlay: { kind: 'recording' }
    });
  }

  /**
   * Puts the given cookie changes (and the page's storage, when still on the
   * same page) back to how they were at the start. Undoable.
   */
  async function restoreRecording(cookies: CookieDiff, includeStorage: boolean) {
    const result = get().recordingResult;
    if (!result) return;
    let failed = 0;
    const restore: CookieRecord[] = [];
    const remove: CookieRecord[] = [];
    for (const cookie of cookies.added) {
      try {
        await cookieWrites.remove(cookie);
        restore.push(cookie);
      } catch {
        failed += 1;
      }
    }
    for (const cookie of cookies.removed) {
      try {
        remove.push(await cookieWrites.set(cookie));
      } catch {
        failed += 1;
      }
    }
    for (const { before, after } of cookies.changed) {
      try {
        await cookieWrites.set(before);
        restore.push(after);
      } catch {
        failed += 1;
      }
    }

    const storageUndo: StorageUndo[] = [];
    const { tab } = get();
    if (includeStorage && tab.id !== null) {
      for (const area of STORAGE_AREAS) {
        const diff = result[area];
        if (!diff || !storageDiffCount(diff)) continue;
        const current = await readFrameQuietly(area);
        if (current.origin !== result.before.origin || tab.id !== result.before.tabId) {
          failed += storageDiffCount(diff);
          continue;
        }
        try {
          for (const entry of diff.added)
            await services.pageStorage.remove(tab.id, area, entry.key);
          for (const entry of diff.removed)
            await services.pageStorage.set(tab.id, area, entry.key, entry.value);
          for (const change of diff.changed)
            await services.pageStorage.set(tab.id, area, change.key, change.before);
          storageUndo.push({
            tabId: tab.id,
            area,
            set: [
              ...diff.added,
              ...diff.changed.map((change) => ({ key: change.key, value: change.after }))
            ],
            remove: diff.removed.map((entry) => entry.key)
          });
        } catch {
          failed += 1;
        }
      }
    }

    const undoId = await pushUndo({
      label: 'Restored the recording’s start',
      restore,
      remove,
      ...(storageUndo.length ? { storage: storageUndo } : {})
    });
    await refreshCookies();
    if (get().storage.area) await loadStorage(get().storage.area as StorageArea);
    set({ overlay: null });
    notify(
      `Restored the state from the start${failed ? `, ${failed} item${failed === 1 ? '' : 's'} skipped` : ''}.`,
      failed ? 'error' : 'success',
      { undoId, reload: touchesPage([...restore, ...remove], storageUndo.length > 0) }
    );
  }

  // ── locks ──────────────────────────────────────────────────

  async function saveLocks(locks: Record<string, CookieRecord>) {
    set({ cookieLocks: locks });
    await services.persistence.saveCookieLocks(locks).catch(() => undefined);
  }

  /** Locks a cookie at its current value, or unlocks it. */
  function toggleCookieLock(cookie: Cookie) {
    const key = getCookieIdentityKey(cookie);
    const locks = { ...get().cookieLocks };
    if (locks[key]) {
      delete locks[key];
      notify(`Unlocked “${cookie.name}”.`);
    } else {
      locks[key] = { ...cookie };
      lockRestores.delete(key);
      notify(
        `Locked “${cookie.name}”. Crumble puts it back if it changes while this panel is open.`
      );
    }
    void saveLocks(locks);
  }

  function dropLock(key: string) {
    const locks = { ...get().cookieLocks };
    delete locks[key];
    lockRestores.delete(key);
    void saveLocks(locks);
  }

  /**
   * Whether the jar's version differs from the locked one in anything a site
   * can change (a missing cookie counts). Identity fields match by key.
   */
  function lockBroken(locked: CookieRecord, current: Cookie | undefined): boolean {
    if (!current) return true;
    const session = Boolean((locked as Partial<Cookie>).session) || !locked.expirationDate;
    const currentSession = Boolean(current.session) || !current.expirationDate;
    return (
      locked.value !== current.value ||
      Boolean(locked.secure) !== Boolean(current.secure) ||
      Boolean(locked.httpOnly) !== Boolean(current.httpOnly) ||
      (locked.sameSite ?? 'unspecified') !== (current.sameSite ?? 'unspecified') ||
      session !== currentSession ||
      (!session && Math.abs((locked.expirationDate ?? 0) - (current.expirationDate ?? 0)) >= 1)
    );
  }

  const lockExpired = (locked: CookieRecord) =>
    !(locked as Partial<Cookie>).session &&
    typeof locked.expirationDate === 'number' &&
    locked.expirationDate * 1000 <= now();

  /** Writes the locked version back, unless it expired or the site keeps fighting. */
  async function restoreLock(key: string, locked: CookieRecord): Promise<boolean> {
    if (lockExpired(locked)) {
      dropLock(key);
      notify(`“${locked.name}” expired, so its lock ended.`);
      return false;
    }
    const recent = (lockRestores.get(key) ?? []).filter((at) => now() - at < LOCK_WINDOW_MS);
    if (recent.length >= LOCK_MAX_RESTORES) {
      dropLock(key);
      notify(
        `Unlocked “${locked.name}”: the site changed it ${recent.length + 1} times in 10 seconds.`,
        'error'
      );
      return false;
    }
    lockRestores.set(key, [...recent, now()]);
    lockWriting.add(key);
    try {
      await cookieWrites.set(locked);
      return true;
    } catch {
      lockWriting.delete(key);
      notify(`“${locked.name}” is locked but couldn’t be restored.`, 'error');
      return false;
    }
  }

  /** Called for every batch of cookie changes. */
  async function enforceLocks(changes: CookieChange[]) {
    const locks = get().cookieLocks;
    const handled = new Set<string>();
    for (const change of changes) {
      const key = getCookieIdentityKey(change.cookie);
      const locked = locks[key];
      // No own-write exemption: Crumble's own restores match the lock, and
      // its edits move the lock before writing.
      if (!locked || handled.has(key)) continue;
      handled.add(key);
      const current = get().cookies.find((cookie) => getCookieIdentityKey(cookie) === key);
      if (!lockBroken(locked, current)) continue;
      const first = !(lockRestores.get(key) ?? []).some((at) => now() - at < LOCK_WINDOW_MS);
      if ((await restoreLock(key, locked)) && first) {
        notify(`Restored locked “${locked.name}”.`);
      }
    }
  }

  /** Locked cookies that changed while the panel was closed. */
  async function restoreLocksAtStart() {
    const storeId = get().tab.cookieStoreId;
    let restored = 0;
    for (const [key, locked] of Object.entries(get().cookieLocks)) {
      if (storeId && locked.storeId && locked.storeId !== storeId) continue;
      const current = get().cookies.find((cookie) => getCookieIdentityKey(cookie) === key);
      if (lockBroken(locked, current) && (await restoreLock(key, locked))) restored += 1;
    }
    if (restored) {
      await refreshCookies();
      notify(
        `Restored ${restored} locked cookie${restored === 1 ? '' : 's'} that changed while Crumble was closed.`
      );
    }
  }

  // ── IndexedDB and Cache Storage (read-only) ────────────────

  /** The open web page's tab, or a message saying why there's none. */
  function siteDataTab(): number {
    const { tab } = get();
    if (!services.siteData) throw new Error('Not available here.');
    if (!tab.isWebPage || tab.id === null) throw new Error('Open a website to see its data.');
    return tab.id;
  }

  const reason = (error: unknown) =>
    error instanceof Error ? error.message : 'Could not be read.';

  /** Reads the overview (databases and caches); open views read again too. */
  async function loadSiteData() {
    const seq = ++siteDataLoadSeq;
    const { tab, siteData: current } = get();
    const keepPath = current.origin === tab.origin ? current.path : [];
    if (!services.siteData || !tab.isWebPage || tab.id === null) {
      set({
        siteData: {
          ...current,
          status: 'error',
          origin: tab.origin,
          databases: [],
          caches: [],
          dbError: 'Open a website to see its data.',
          cacheError: null,
          path: []
        }
      });
      return;
    }
    set({
      siteData: {
        ...current,
        status: current.status === 'ready' && current.origin === tab.origin ? 'ready' : 'loading',
        path: keepPath
      }
    });
    const tabId = tab.id;
    const [databases, caches] = await Promise.allSettled([
      services.siteData.databases(tabId),
      services.siteData.caches(tabId)
    ]);
    if (seq !== siteDataLoadSeq) return;
    const both = databases.status === 'rejected' && caches.status === 'rejected';
    // Keep the user where they were, up to the first step that no longer exists.
    const dbs = databases.status === 'fulfilled' ? databases.value.databases : [];
    const cacheList = caches.status === 'fulfilled' ? caches.value.caches : [];
    const exists = (step: SiteDataStep) =>
      step.kind === 'store' || step.kind === 'record'
        ? dbs.some((db) => db.name === step.db && db.stores.some((s) => s.name === step.store.name))
        : cacheList.some((cache) => cache.name === step.cache.name);
    const path = get().siteData.path;
    const gone = path.findIndex((step) => !exists(step));
    const keptPath = gone === -1 ? path : path.slice(0, gone);
    set({
      siteData: {
        status: both ? 'error' : 'ready',
        origin:
          databases.status === 'fulfilled'
            ? databases.value.origin
            : caches.status === 'fulfilled'
              ? caches.value.origin
              : tab.origin,
        databases: databases.status === 'fulfilled' ? databases.value.databases : [],
        caches: caches.status === 'fulfilled' ? caches.value.caches : [],
        dbError: databases.status === 'rejected' ? reason(databases.reason) : null,
        cacheError: caches.status === 'rejected' ? reason(caches.reason) : null,
        kind: get().siteData.kind,
        path: keptPath,
        revision: get().siteData.revision + 1
      }
    });
  }

  /** Goes one step deeper into site data. */
  function openSiteData(step: SiteDataStep) {
    const { siteData } = get();
    // A record or response opens on top of its list, replacing another one.
    const base =
      (step.kind === 'record' || step.kind === 'entry') &&
      (siteData.path.at(-1)?.kind === 'record' || siteData.path.at(-1)?.kind === 'entry')
        ? siteData.path.slice(0, -1)
        : siteData.path;
    // A search names what to open; inside, it would mean something else.
    const listChanges = step.kind === 'store' || step.kind === 'cache';
    set({
      siteData: { ...siteData, path: [...base, step] },
      ...(listChanges ? { search: '' } : {})
    });
  }

  /** Goes back to a depth: 0 is the overview; by default one step up. */
  /** Switches the overview between IndexedDB and Cache Storage. */
  function setSiteDataKind(kind: SiteDataKind) {
    const { siteData, search } = get();
    if (siteData.kind === kind && siteData.path.length === 0) return;
    // A search inside a store or cache doesn't carry over; one over names does.
    set({
      siteData: { ...siteData, kind, path: [] },
      ...(siteData.path.length ? { search: '' } : { search })
    });
  }

  function siteDataBack(depth?: number) {
    const { siteData } = get();
    const to = depth ?? Math.max(0, siteData.path.length - 1);
    const path = siteData.path.slice(0, to);
    const listChanges =
      path.filter((step) => step.kind === 'store' || step.kind === 'cache').length !==
      siteData.path.filter((step) => step.kind === 'store' || step.kind === 'cache').length;
    set({ siteData: { ...siteData, path }, ...(listChanges ? { search: '' } : {}) });
  }

  const siteData = {
    load: loadSiteData,
    open: openSiteData,
    setKind: setSiteDataKind,
    back: siteDataBack,
    records: (db: string, store: string, offset: number, query = '') =>
      services.siteData!.records(siteDataTab(), db, store, offset, query),
    record: (db: string, store: string, record: DbRecord) =>
      services.siteData!.record(siteDataTab(), db, store, record),
    cacheEntries: (cache: string, offset: number, query = '') =>
      services.siteData!.cacheEntries(siteDataTab(), cache, offset, query),
    cacheResponse: (cache: string, entry: CacheEntry) =>
      services.siteData!.cacheResponse(siteDataTab(), cache, entry)
  };

  // ── reset presets ──────────────────────────────────────────

  /** What a preset would remove on the open site, for the preview. */
  async function previewReset(preset: ResetPreset, keepPinned: boolean): Promise<ResetPlan | null> {
    const { tab } = get();
    if (!tab.isWebPage || tab.id === null) return null;
    await refreshCookies();
    const [local, session] =
      preset === 'fresh'
        ? await Promise.all([readFrameQuietly('localStorage'), readFrameQuietly('sessionStorage')])
        : [
            { origin: '', entries: [] },
            { origin: '', entries: [] }
          ];
    const plan = planReset({
      preset,
      site: registrableDomain(tab.domain.toLowerCase()),
      origin: local.origin || session.origin,
      cookies: get().cookies,
      localStorage: local.entries,
      sessionStorage: session.entries,
      keepPinned,
      cookiePins: get().cookiePins,
      storagePins: get().storagePins
    });
    return { ...plan, tabId: tab.id };
  }

  /** Removes what the plan lists. One undo puts all of it back. */
  async function runReset(plan: ResetPlan) {
    const { tab } = get();
    if (tab.id === null) return;
    // Locks on removed cookies end first, so they aren't put back.
    const lockedKeys = plan.cookies
      .map((cookie) => getCookieIdentityKey(cookie))
      .filter((key) => get().cookieLocks[key]);
    if (lockedKeys.length) {
      const locks = { ...get().cookieLocks };
      for (const key of lockedKeys) delete locks[key];
      await saveLocks(locks);
    }
    let failed = 0;
    const deleted: Cookie[] = [];
    for (const cookie of plan.cookies) {
      try {
        await cookieWrites.remove(cookie);
        deleted.push(cookie);
      } catch {
        failed += 1;
      }
    }
    const storageUndo: StorageUndo[] = [];
    for (const area of ['localStorage', 'sessionStorage'] as const) {
      const entries = plan[area];
      if (!entries.length) continue;
      // Only on the page the plan was read from: the same tab, still on the
      // same origin (another tab of the site has its own sessionStorage).
      const sameTab = plan.tabId === undefined || plan.tabId === tab.id;
      const page = sameTab ? await readFrameQuietly(area) : { origin: '' };
      if (!sameTab || page.origin !== plan.origin) {
        failed += entries.length;
        continue;
      }
      const removed: StorageEntry[] = [];
      for (const entry of entries) {
        try {
          await services.pageStorage.remove(tab.id, area, entry.key);
          removed.push(entry);
        } catch {
          failed += 1;
        }
      }
      if (removed.length) storageUndo.push({ tabId: tab.id, area, set: removed, remove: [] });
    }
    const cleared = deleted.length + storageUndo.reduce((n, s) => n + s.set.length, 0);
    if (!cleared) {
      notify('Nothing was cleared.', failed ? 'error' : 'info');
      return;
    }
    const label =
      plan.preset === 'fresh' ? `Fresh visit on ${plan.site}` : `Logged out of ${plan.site}`;
    const undoId = await pushUndo({
      label,
      restore: deleted,
      remove: [],
      ...(storageUndo.length ? { storage: storageUndo } : {})
    });
    await refreshCookies();
    if (get().storage.area) await loadStorage(get().storage.area as StorageArea);
    notify(
      `${label}: cleared ${cleared} item${cleared === 1 ? '' : 's'}${failed ? `, ${failed} couldn’t be cleared` : ''}.`,
      failed ? 'error' : 'success',
      { undoId, reload: true }
    );
  }

  // ── quick toggles ──────────────────────────────────────────

  /** Flips an on/off cookie value in place. Undoable, with Reload page. */
  async function toggleCookieFlag(cookie: Cookie) {
    const flag = parseFlag(cookie.value);
    if (!flag) return;
    await saveCookie({ ...cookie, value: flag.opposite }, cookie, {
      select: false,
      message: `“${cookie.name}” ${flag.on ? 'off' : 'on'}: ${cookie.value} → ${flag.opposite}.`
    });
  }

  /** Flips an on/off storage value in place. Undoable, with Reload page. */
  async function toggleStorageFlag(entry: StorageEntry) {
    const flag = parseFlag(entry.value);
    if (!flag) return;
    await saveStorageEntry(entry.key, flag.opposite, entry.key, {
      select: false,
      message: `“${entry.key}” ${flag.on ? 'off' : 'on'}: ${entry.value} → ${flag.opposite}.`
    });
  }

  // ── settings ───────────────────────────────────────────────

  function clearTimeline() {
    set({ timeline: [], timelineSeenId: timelineSeq });
  }

  function markTimelineSeen() {
    set({ timelineSeenId: timelineSeq });
  }

  function updateSettings(patch: Partial<AppState['settings']>) {
    const settings = { ...get().settings, ...patch };
    set({
      settings,
      // A smaller Activity size applies right away.
      timeline: get().timeline.slice(0, settings.timelineSize)
    });
    void services.persistence.saveSettings(settings).catch(() => undefined);
  }

  function setMask(mask: boolean) {
    updateSettings({ mask });
  }

  function setGroupBySite(groupBySite: boolean) {
    updateSettings({ groupBySite });
  }

  function setSiteSort(siteSort: AppState['settings']['siteSort']) {
    updateSettings({ siteSort });
  }

  /** Collapse or expand site groups in the All sites view (kept for this panel session). */
  function setSitesCollapsed(sites: string[], collapsed: boolean) {
    const collapsedSites = { ...get().collapsedSites };
    for (const site of sites) collapsedSites[site] = collapsed;
    set({ collapsedSites });
  }

  async function copy(text: string, what: string) {
    const ok = await services.copy(text);
    notify(ok ? `Copied ${what}.` : 'The clipboard is not available.', ok ? 'success' : 'error');
    return ok;
  }

  /**
   * Async actions are called fire-and-forget from the UI. A failure (a tab
   * closed mid-read, storage quota, a browser refusal) becomes an error
   * toast instead of an unhandled rejection.
   */
  function guard<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
    return async (...args: A): Promise<R | undefined> => {
      try {
        return await action(...args);
      } catch (error) {
        fail(error, 'Something went wrong. Try again.');
        return undefined;
      }
    };
  }

  const safe = {
    refreshTab: guard(refreshTab),
    enforceLocks: guard(enforceLocks),
    restoreLocksAtStart: guard(restoreLocksAtStart),
    refreshCookies: guard(refreshCookies),
    refreshAccess: guard(refreshAccess),
    afterAccessChange: guard(afterAccessChange),
    requestAccess: guard(requestAccess),
    loadStorage: guard(loadStorage),
    undo: guard(undo),
    saveCookie: guard(saveCookie),
    deleteCookies: guard(deleteCookies),
    importCookies: guard(importCookies),
    exportCookies: guard(exportCookies),
    exportCookiesAs: guard(exportCookiesAs),
    saveStorageEntry: guard(saveStorageEntry),
    removeStorageEntries: guard(removeStorageEntries),
    importStorage: guard(importStorage),
    exportStorage: guard(exportStorage),
    saveProfile: guard(saveProfile),
    deleteProfile: guard(deleteProfile),
    applyProfile: guard(applyProfile),
    importProfile: guard(importProfile),
    exportProfile: guard(exportProfile),
    diffProfile: guard(diffProfile),
    copy: guard(copy)
  };

  return {
    // start rejects on purpose: the entry point shows a startup error.
    start,
    ...safe,
    setScope,
    setSiteMode,
    setSearch,
    setFilter,
    select,
    open,
    close,
    notify,
    dismissNotice,
    toggleCookiePin,
    toggleStoragePin,
    findProfileByName,
    reloadPage: guard(reloadPage),
    clearTimeline,
    markTimelineSeen,
    toggleCookieFlag: guard(toggleCookieFlag),
    toggleCookieLock,
    previewReset,
    siteData,
    runReset: guard(runReset),
    toggleStorageFlag: guard(toggleStorageFlag),
    startRecording: guard(startRecording),
    stopRecording: guard(stopRecording),
    cancelRecording,
    restoreRecording: guard(restoreRecording),
    setMask,
    setGroupBySite,
    setSiteSort,
    updateSettings,
    setSitesCollapsed
  };
}

function pruneChanged(changedAt: Record<string, number>, stamp: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, time] of Object.entries(changedAt)) {
    if (stamp - time < CHANGE_HIGHLIGHT_MS) out[key] = time;
  }
  return out;
}
