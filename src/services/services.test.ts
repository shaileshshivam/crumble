import { describe, expect, it, vi } from 'vitest';
import { applyCookieChanges, createCookieService, CookieOperationError } from './cookies';
import { createPageStorageService, explainInjectionError, PageStorageError } from './page-storage';
import { createPersistence, KEYS, LEGACY_KEYS, migrateLegacy } from './persistence';
import { createTabService, describeTab } from './tabs';
import { createStore, createSelector } from '../core/store';
import {
  createFakeCookies,
  createFakeScripting,
  createFakeTabs,
  createMemoryArea,
  immediate,
  makeCookie
} from '../test/fakes';

describe('store', () => {
  it('notifies only on real changes and memoizes selectors', () => {
    const store = createStore({ a: 1, list: [1, 2, 3] });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setState({ a: 1 });
    expect(listener).not.toHaveBeenCalled();
    store.setState((s) => ({ a: s.a + 1 }));
    expect(listener).toHaveBeenCalledTimes(1);

    const compute = vi.fn((list: number[]) => list.filter((n) => n > 1));
    const select = createSelector((s: { list: number[] }) => [s.list] as const, compute);
    const first = select(store.getState());
    store.setState({ a: 5 });
    expect(select(store.getState())).toBe(first);
    expect(compute).toHaveBeenCalledTimes(1);
  });
});

describe('cookie service', () => {
  it('merges partitioned cookies and tolerates browsers without CHIPS', async () => {
    const plain = makeCookie({ name: 'a', domain: 'x.com' });
    const chip = makeCookie({
      name: 'a',
      domain: 'x.com',
      partitionKey: { topLevelSite: 'https://top.com' }
    });
    const fake = createFakeCookies([plain, chip]);
    expect(await createCookieService(fake.api, () => undefined).getAll()).toHaveLength(2);

    const old = createFakeCookies([plain, chip], { partitionSupport: false });
    expect(await createCookieService(old.api, () => undefined).getAll()).toEqual([plain]);
  });

  it('throws a typed error carrying Chrome’s reason when set fails', async () => {
    const fake = createFakeCookies();
    const service = createCookieService(fake.api, () => 'Failed to parse or set cookie named "x".');
    fake.rejectNextSet();
    const attempt = service.set({ name: 'x', value: '1', domain: 'x.com' });
    await expect(attempt).rejects.toBeInstanceOf(CookieOperationError);
    const quiet = createCookieService(fake.api, () => undefined);
    await expect(quiet.remove({ name: 'missing', value: '', domain: 'x.com' })).rejects.toThrow(
      /could not be removed/
    );
  });

  it('keeps host-only cookies host-only when writing', async () => {
    const fake = createFakeCookies();
    const service = createCookieService(fake.api, () => undefined);
    const written = await service.set({
      name: 'h',
      value: '1',
      domain: 'app.x.com',
      hostOnly: true
    });
    expect(written.domain).toBe('app.x.com');
    expect(written.hostOnly).toBe(true);
    expect(fake.calls.set[0]).not.toHaveProperty('domain');
  });

  it('batches change events and drops overwrite removals', async () => {
    const fake = createFakeCookies([makeCookie({ name: 'a', domain: 'x.com', value: '1' })]);
    const queued: Array<() => void> = [];
    const service = createCookieService(
      fake.api,
      () => undefined,
      (flush) => queued.push(flush)
    );
    const listener = vi.fn();
    const stop = service.onChanged(listener);

    await service.set({ name: 'a', value: '2', domain: 'x.com', hostOnly: true });
    await service.set({ name: 'b', value: '1', domain: 'x.com', hostOnly: true });
    expect(queued).toHaveLength(1);
    queued[0]!();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(
      listener.mock.calls[0]![0].map((c: { cookie: { name: string }; removed: boolean }) => [
        c.cookie.name,
        c.removed
      ])
    ).toEqual([
      ['a', false],
      ['b', false]
    ]);
    stop();
    expect(fake.listenerCount()).toBe(0);
  });

  it('applies change batches by full identity', () => {
    const a = makeCookie({ name: 'a', domain: 'x.com', value: '1' });
    const chip = makeCookie({
      name: 'a',
      domain: 'x.com',
      partitionKey: { topLevelSite: 'https://t.com' }
    });
    const updated = { ...a, value: '2' };
    const result = applyCookieChanges(
      [a, chip],
      [
        { removed: false, cookie: updated, cause: 'explicit' },
        { removed: true, cookie: chip, cause: 'explicit' }
      ]
    );
    expect(result.cookies).toEqual([updated]);
    expect(result.touched).toHaveLength(1);
  });
});

describe('page storage service', () => {
  it('reads every frame and reports per-frame errors', async () => {
    const fake = createFakeScripting({
      0: { origin: 'https://app.x.com', local: [{ key: 'theme', value: 'dark' }] },
      3: { origin: 'https://widget.y.com', local: [{ key: 'w', value: '1' }] },
      4: { origin: 'null', error: 'The operation is insecure.' }
    });
    const service = createPageStorageService(fake.api);
    const frames = await service.read(1, 'localStorage', { allFrames: true });
    expect(frames.map((f) => [f.frameId, f.origin, f.entries.length, f.error])).toEqual([
      [0, 'https://app.x.com', 1, null],
      [3, 'https://widget.y.com', 1, null],
      [4, 'null', 0, 'The operation is insecure.']
    ]);
  });

  it('writes, removes and clears, and explains injection failures', async () => {
    const fake = createFakeScripting({ 0: { origin: 'https://x.com' } });
    const service = createPageStorageService(fake.api);
    await service.set(1, 'sessionStorage', 'k', 'v');
    expect(fake.session()).toEqual({ k: 'v' });
    await service.remove(1, 'sessionStorage', 'k');
    expect(fake.session()).toEqual({});

    fake.failWith(
      'Cannot access contents of url "https://x.com/". Extension manifest must request permission to access this host.'
    );
    await expect(service.read(1, 'localStorage')).rejects.toBeInstanceOf(PageStorageError);
    await expect(service.read(1, 'localStorage')).rejects.toThrow(/needs permission/);
    expect(explainInjectionError(new Error('Cannot access a chrome:// URL'))).toMatch(
      /Browser pages/
    );
  });
});

describe('persistence', () => {
  it('round-trips state and keeps undo in session storage only', async () => {
    const local = createMemoryArea();
    const session = createMemoryArea();
    const persistence = createPersistence(local, session);
    await persistence.saveCookiePins({ k: true });
    const settings = {
      mask: true,
      groupBySite: false,
      siteSort: 'count',
      density: 'compact',
      timelineSize: 2000,
      reloadPrompt: false
    } as const;
    await persistence.saveSettings(settings);
    await persistence.saveUndo([
      { id: 'u1', label: 'Deleted', createdAt: '', restore: [], remove: [] }
    ]);
    const loaded = await persistence.load();
    expect(loaded.cookiePins).toEqual({ k: true });
    expect(loaded.settings).toEqual(settings);
    expect(loaded.undo).toHaveLength(1);
    expect(local.data[KEYS.undo]).toBeUndefined();
    // Unknown values fall back to defaults.
    await local.set({ [KEYS.settings]: { density: 'huge', timelineSize: 7 } });
    expect((await persistence.load()).settings).toMatchObject({
      density: 'comfortable',
      timelineSize: 500,
      reloadPrompt: true
    });
    expect(session.data[KEYS.undo]).toBeDefined();
  });

  it('migrates legacy localStorage once and removes the old keys', async () => {
    const legacyData: Record<string, string> = {
      [LEGACY_KEYS.cookiePins]: JSON.stringify({ 'x.com:sid': true }),
      [LEGACY_KEYS.mask]: 'true',
      [LEGACY_KEYS.snapshot]: JSON.stringify({
        kind: 'cookie-snatcher-delete-snapshot',
        version: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
        reason: 'bulk',
        count: 1,
        cookies: [{ name: 'sid', value: 'v', domain: 'x.com', path: '/' }]
      })
    };
    const legacy = {
      getItem: (key: string) => legacyData[key] ?? null,
      removeItem: (key: string) => delete legacyData[key]
    };
    const local = createMemoryArea();
    const session = createMemoryArea();
    expect(await migrateLegacy(legacy, local, session)).toEqual({ migrated: true });
    const loaded = await createPersistence(local, session).load();
    expect(loaded.cookiePins).toEqual({ 'x.com:sid': true });
    expect(loaded.settings.mask).toBe(true);
    expect(Object.keys(legacyData)).toEqual([]);
    expect(await migrateLegacy(legacy, local, session)).toEqual({ migrated: false });
  });
});

describe('tab service', () => {
  it('describes web and browser pages', () => {
    expect(describeTab({ id: 2, url: 'https://a.example.com/x' } as chrome.tabs.Tab)).toMatchObject(
      {
        domain: 'a.example.com',
        origin: 'https://a.example.com',
        isWebPage: true
      }
    );
    expect(describeTab({ id: 2, url: 'chrome://settings' } as chrome.tabs.Tab).isWebPage).toBe(
      false
    );
  });

  it('signals navigation of the active tab', () => {
    const tabs = createFakeTabs();
    const service = createTabService(tabs.api, undefined);
    const listener = vi.fn();
    const stop = service.onActiveTabChanged(listener);
    tabs.navigate('https://other.com/');
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    tabs.navigate('https://third.com/');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('runs callbacks synchronously with the immediate scheduler', () => {
    const flush = vi.fn();
    immediate(flush);
    expect(flush).toHaveBeenCalled();
  });
});

describe('pinned tab service', () => {
  it('follows only its own tab', async () => {
    const { createPinnedTabService, pinnedTabIdFrom } = await import('./tabs');
    const tabs = createFakeTabs({ id: 7, url: 'https://a.com/' });
    const service = createPinnedTabService(7, {
      ...tabs.api,
      get: async () => ({ id: 7, url: 'https://a.com/' }) as chrome.tabs.Tab
    });
    expect((await service.getActiveTab()).domain).toBe('a.com');
    const listener = vi.fn();
    service.onActiveTabChanged(listener);
    tabs.navigate('https://a.com/next');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(pinnedTabIdFrom('?tab=12')).toBe(12);
    expect(pinnedTabIdFrom('?tab=abc')).toBeNull();
    const gone = createPinnedTabService(9, {
      ...tabs.api,
      get: async () => Promise.reject(new Error('No tab'))
    });
    expect((await gone.getActiveTab()).isWebPage).toBe(false);
  });
});
