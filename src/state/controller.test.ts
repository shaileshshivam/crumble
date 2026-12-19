import { DEFAULT_SETTINGS } from '../services/persistence';
import { describe, expect, it, vi } from 'vitest';
import { getCookieIdentityKey } from '../../app/cookie-data.js';
import { createStore } from '../core/store';
import { createCookieService } from '../services/cookies';
import { createPageStorageService } from '../services/page-storage';
import { createPersistence } from '../services/persistence';
import type { DbInfo, SiteDataService } from '../services/site-data';
import { createTabService } from '../services/tabs';
import {
  createFakeCookies,
  createFakeScripting,
  createFakeStorageWatch,
  createFakeTabs,
  createMemoryArea,
  immediate,
  makeCookie
} from '../test/fakes';
import { createInitialState } from './app-state';
import { createAppController } from './controller';
import {
  selectCookieFlags,
  selectFilterCounts,
  selectVisibleCookies,
  selectVisibleStorage
} from './selectors';

async function setup(
  cookies: Parameters<typeof createFakeCookies>[0] = [
    makeCookie({ name: 'sid', domain: 'app.example.com', value: 'abc' }),
    makeCookie({
      name: 'pref',
      domain: '.example.com',
      value: 'dark',
      expirationDate: 4_000_000_000
    }),
    makeCookie({ name: 'other', domain: 'other.com', value: '1' })
  ],
  siteData?: SiteDataService
) {
  const fakeCookies = createFakeCookies(cookies);
  const fakeScripting = createFakeScripting({
    0: {
      origin: 'https://app.example.com',
      local: [
        { key: 'theme', value: 'dark' },
        { key: 'token', value: '{"a":1}' }
      ]
    }
  });
  const tabs = createFakeTabs();
  const local = createMemoryArea();
  const session = createMemoryArea();
  const store = createStore(createInitialState());
  const download = vi.fn(async () => true);
  const copy = vi.fn(async () => true);
  const watch = createFakeStorageWatch();
  const controller = createAppController(store, {
    storageWatch: watch.service,
    ...(siteData ? { siteData } : {}),
    cookies: createCookieService(fakeCookies.api, () => undefined, immediate),
    tabs: createTabService(tabs.api, undefined),
    pageStorage: createPageStorageService(fakeScripting.api),
    persistence: createPersistence(local, session),
    download,
    copy,
    now: () => 1_800_000_000_000
  });
  const stop = await controller.start();
  return {
    store,
    controller,
    fakeCookies,
    fakeScripting,
    tabs,
    local,
    session,
    download,
    copy,
    watch,
    stop
  };
}

const names = (store: ReturnType<typeof createStore<ReturnType<typeof createInitialState>>>) =>
  selectVisibleCookies(store.getState()).map((cookie) => cookie.name);

describe('app controller', () => {
  it('loads the site’s cookies and follows tab changes', async () => {
    const { store, tabs } = await setup();
    expect(store.getState().ready).toBe(true);
    expect(names(store)).toEqual(['pref', 'sid']);
    store.setState({ siteMode: 'all' });
    expect(names(store).sort()).toEqual(['other', 'pref', 'sid']);
    store.setState({ siteMode: 'site' });

    tabs.navigate('https://other.com/');
    await vi.waitFor(() => expect(store.getState().tab.domain).toBe('other.com'));
    expect(names(store)).toEqual(['other']);
  });

  it('filters, counts and searches', async () => {
    const { store, controller } = await setup();
    expect(selectFilterCounts(store.getState())).toMatchObject({ all: 2, session: 1 });
    controller.setFilter('session');
    expect(names(store)).toEqual(['sid']);
    controller.setFilter('all');
    controller.setSearch('dark');
    expect(names(store)).toEqual(['pref']);
  });

  it('applies live cookie changes and marks them changed', async () => {
    const { store, fakeCookies } = await setup();
    fakeCookies.external(makeCookie({ name: 'new', domain: 'app.example.com', value: 'x' }));
    expect(names(store)).toContain('new');
    const key = getCookieIdentityKey(fakeCookies.find('new')[0]!);
    expect(store.getState().changedAt[key]).toBe(1_800_000_000_000);
  });

  it('renaming a cookie replaces it, moves its pin, and undo restores it', async () => {
    const { store, controller, fakeCookies } = await setup();
    const sid = fakeCookies.find('sid')[0]!;
    controller.toggleCookiePin(sid);

    const ok = await controller.saveCookie({ ...sid, name: 'session' }, sid);
    expect(ok).toBe(true);
    expect(fakeCookies.find('sid')).toHaveLength(0);
    expect(fakeCookies.find('session')[0]).toMatchObject({ hostOnly: true, value: 'abc' });
    expect(names(store)[0]).toBe('session'); // still pinned first
    expect(store.getState().notice?.undoId).toBeTruthy();

    await controller.undo();
    expect(fakeCookies.find('session')).toHaveLength(0);
    expect(fakeCookies.find('sid')).toHaveLength(1);
  });

  it('deletes with undo and reports failures', async () => {
    const { store, controller, fakeCookies } = await setup();
    const targets = selectVisibleCookies(store.getState());
    expect(await controller.deleteCookies(targets)).toBe(2);
    expect(store.getState().notice?.text).toBe('Deleted 2 cookies.');
    expect(names(store)).toEqual([]);

    await controller.undo(store.getState().notice?.undoId);
    expect(fakeCookies.find('sid')).toHaveLength(1);
    expect(fakeCookies.find('pref')[0]).toMatchObject({ domain: '.example.com', hostOnly: false });
  });

  it('imports cookies and can undo the import', async () => {
    const { store, controller, fakeCookies } = await setup();
    const result = await controller.importCookies([
      { name: 'sid', value: 'replaced', domain: 'app.example.com', path: '/', hostOnly: true },
      { name: 'fresh', value: '1', domain: 'app.example.com', path: '/' },
      { nope: true }
    ]);
    expect(result).toEqual({ imported: 2, invalid: 1, failed: 0 });
    expect(fakeCookies.find('sid')[0]!.value).toBe('replaced');
    await controller.undo();
    expect(fakeCookies.find('sid')[0]!.value).toBe('abc');
    expect(fakeCookies.find('fresh')).toHaveLength(0);
    expect(store.getState().undo).toHaveLength(0);
  });

  it('exports to a file or the clipboard', async () => {
    const { store, controller, download, copy } = await setup();
    await controller.exportCookies(selectVisibleCookies(store.getState()), 'file');
    const [[filename, payload]] = download.mock.calls as unknown as [
      [string, Array<{ name: string }>]
    ];
    expect(filename).toMatch(/^crumble-cookies-app\.example\.com-.*\.json$/);
    expect(payload.map((c) => c.name)).toEqual(['pref', 'sid']);
    await controller.exportCookies([], 'clipboard');
    expect(copy).toHaveBeenCalledWith('[]');
  });

  it('edits page storage with undo', async () => {
    const { store, controller, fakeScripting } = await setup();
    controller.setScope('localStorage');
    await vi.waitFor(() => expect(store.getState().storage.status).toBe('ready'));
    expect(selectVisibleStorage(store.getState()).map((e) => e.key)).toEqual(['theme', 'token']);

    await controller.saveStorageEntry('mode', 'light', 'theme');
    expect(fakeScripting.local()).toEqual({ token: '{"a":1}', mode: 'light' });
    await controller.undo();
    expect(fakeScripting.local()).toEqual({ token: '{"a":1}', theme: 'dark' });

    await controller.removeStorageEntries(['token']);
    expect(fakeScripting.local()).toEqual({ theme: 'dark' });
    await controller.undo();
    expect(fakeScripting.local()).toMatchObject({ token: '{"a":1}' });
  });

  it('saves a site profile, applies it later, and undoes the apply', async () => {
    const { store, controller, fakeCookies, local } = await setup();
    const profile = await controller.saveProfile('Logged in');
    expect(profile?.cookies.map((c) => c.name).sort()).toEqual(['pref', 'sid']); // site only
    expect(profile?.localStorageEntries).toHaveLength(2);
    expect(local.data['crumble.profiles']).toHaveLength(1);

    await controller.deleteCookies(fakeCookies.find('sid'));
    await controller.applyProfile(profile!.id);
    expect(fakeCookies.find('sid')[0]).toMatchObject({ value: 'abc', hostOnly: true });
    expect(store.getState().notice?.text).toMatch(/Applied “Logged in”/);

    await controller.undo();
    expect(fakeCookies.find('sid')).toHaveLength(0);

    const diff = await controller.diffProfile(profile!.id);
    expect(diff?.summary.removed).toBe(1);
  });

  it('round-trips a profile through export and import', async () => {
    const { store, controller, download } = await setup();
    const profile = await controller.saveProfile('A');
    await controller.exportProfile(profile!.id, 'file');
    const payload = (download.mock.calls[0] as unknown as [string, unknown])[1];
    await controller.deleteProfile(profile!.id);
    expect(store.getState().profiles).toHaveLength(0);
    const imported = await controller.importProfile(payload);
    expect(imported?.name).toBe('A');
    expect(await controller.importProfile({ junk: 1 })).toBeNull();
    expect(store.getState().notice?.tone).toBe('error');
  });

  it('persists pins and the mask setting', async () => {
    const { controller, fakeCookies, local } = await setup();
    controller.toggleCookiePin(fakeCookies.find('pref')[0]!);
    controller.setMask(true);
    await vi.waitFor(() =>
      expect(local.data['crumble.settings']).toEqual({ ...DEFAULT_SETTINGS, mask: true })
    );
    expect(Object.keys(local.data['crumble.pins.cookies'] as object)).toHaveLength(1);
  });

  it('stops listening when stopped', async () => {
    const { stop, fakeCookies } = await setup();
    stop();
    expect(fakeCookies.listenerCount()).toBe(0);
  });
});

describe('app controller failures', () => {
  it('turns a failing action into an error toast instead of a rejection', async () => {
    const { store, controller, local } = await setup();
    local.set = async () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    const profile = await controller.saveProfile('X');
    expect(profile).toBeNull();
    await expect(controller.deleteProfile('missing')).resolves.toBeUndefined();
    expect(store.getState().notice).toMatchObject({
      tone: 'error',
      text: 'QUOTA_BYTES quota exceeded'
    });
  });
});

describe('reload to apply', () => {
  it('offers a reload only when the change reaches the inspected page', async () => {
    const { store, controller, tabs, fakeCookies } = await setup();
    const [sid] = fakeCookies.find('sid');
    await controller.saveCookie({ ...sid!, value: 'new' }, sid!);
    expect(store.getState().notice).toMatchObject({ reload: true });

    // Another site's cookie doesn't affect this page.
    controller.setSiteMode('all');
    const [other] = fakeCookies.find('other');
    await controller.saveCookie({ ...other!, value: '2' }, other!);
    expect(store.getState().notice?.reload).toBeUndefined();

    await controller.deleteCookies([other!]);
    expect(store.getState().notice?.reload).toBeUndefined();
    await controller.undo();
    expect(store.getState().notice?.reload).toBeUndefined();

    await controller.reloadPage();
    expect(tabs.reloads).toEqual([1]);
    expect(store.getState().notice).toBeNull();
  });

  it('offers a reload after page storage changes', async () => {
    const { store, controller } = await setup();
    controller.setScope('localStorage');
    await vi.waitFor(() => expect(store.getState().storage.status).toBe('ready'));
    await controller.saveStorageEntry('mode', 'light', null);
    expect(store.getState().notice).toMatchObject({ reload: true });
  });
});

describe('activity timeline', () => {
  it('records site changes and Crumble’s own edits with diffs', async () => {
    const { store, controller, fakeCookies } = await setup();
    fakeCookies.external(makeCookie({ name: 'fresh', domain: 'app.example.com', value: '1' }));
    const [sid] = fakeCookies.find('sid');
    await controller.saveCookie({ ...sid!, value: 'edited' }, sid!);
    fakeCookies.externalRemove(fakeCookies.find('fresh')[0]!, 'expired');

    const timeline = store.getState().timeline;
    expect(timeline.map((e) => [e.kind, e.cookie.name, e.byCrumble])).toEqual([
      ['expired', 'fresh', false],
      ['changed', 'sid', true],
      ['added', 'fresh', false]
    ]);
    expect(timeline[1]).toMatchObject({ previous: { value: 'abc' }, fields: ['value'] });

    // New entries until seen; clearing empties the log.
    expect((timeline[0]?.id ?? 0) > store.getState().timelineSeenId).toBe(true);
    controller.markTimelineSeen();
    expect(store.getState().timelineSeenId).toBe(timeline[0]?.id);
    controller.clearTimeline();
    expect(store.getState().timeline).toEqual([]);
  });
});

it('diffs Crumble’s edit even when the change event arrives after the refresh', async () => {
  const fakeCookies = createFakeCookies([
    makeCookie({ name: 'sid', domain: 'app.example.com', value: 'old' })
  ]);
  const queued: Array<() => void> = [];
  const store = createStore(createInitialState());
  const controller = createAppController(store, {
    // Change events are delivered later (as in Chrome, batched per frame).
    cookies: createCookieService(
      fakeCookies.api,
      () => undefined,
      (flush) => queued.push(flush)
    ),
    tabs: createTabService(createFakeTabs().api, undefined),
    pageStorage: createPageStorageService(createFakeScripting({}).api),
    persistence: createPersistence(createMemoryArea(), createMemoryArea()),
    download: vi.fn(async () => true),
    copy: vi.fn(async () => true)
  });
  await controller.start();
  const [sid] = fakeCookies.find('sid');
  await controller.saveCookie({ ...sid!, value: 'new' }, sid!);
  expect(store.getState().cookies[0]?.value).toBe('new'); // list already refreshed
  queued.splice(0).forEach((flush) => flush());
  expect(store.getState().timeline[0]).toMatchObject({
    kind: 'changed',
    byCrumble: true,
    previous: { value: 'old' },
    cookie: { value: 'new' }
  });
});

describe('record and compare', () => {
  it('compares cookies and page storage, restores the start, and undoes that', async () => {
    const { store, controller, fakeCookies, fakeScripting } = await setup();
    await controller.startRecording();
    expect(store.getState().recording?.site).toBe('example.com');

    fakeCookies.external(makeCookie({ name: 'fresh', domain: 'app.example.com', value: '1' }));
    const [sid] = fakeCookies.find('sid');
    fakeCookies.external({ ...sid!, value: 'logged-in' });
    fakeCookies.externalRemove(fakeCookies.find('pref')[0]!);
    fakeCookies.external(makeCookie({ name: 'elsewhere', domain: 'other.com', value: 'x' }));
    controller.setScope('localStorage');
    await vi.waitFor(() => expect(store.getState().storage.status).toBe('ready'));
    await controller.saveStorageEntry('token', 'new', 'token');

    await controller.stopRecording();
    const result = store.getState().recordingResult!;
    expect(store.getState()).toMatchObject({ recording: null, overlay: { kind: 'recording' } });
    expect(result.cookies.added.map((c) => c.name).sort()).toEqual(['elsewhere', 'fresh']);
    expect(result.cookies.removed.map((c) => c.name)).toEqual(['pref']);
    expect(result.cookies.changed.map((c) => c.after.value)).toEqual(['logged-in']);
    expect(result.localStorage?.changed).toEqual([
      { key: 'token', before: '{"a":1}', after: 'new' }
    ]);

    // Restore only this site's cookies, plus storage.
    const site = {
      added: result.cookies.added.filter((c) => c.domain !== 'other.com'),
      removed: result.cookies.removed,
      changed: result.cookies.changed
    };
    await controller.restoreRecording(site, true);
    expect(fakeCookies.find('fresh')).toEqual([]);
    expect(fakeCookies.find('sid')[0]?.value).toBe('abc');
    expect(fakeCookies.find('pref')).toHaveLength(1);
    expect(fakeCookies.find('elsewhere')).toHaveLength(1);
    expect(fakeScripting.local()).toMatchObject({ token: '{"a":1}' });
    expect(store.getState().notice).toMatchObject({ tone: 'success', reload: true });

    await controller.undo();
    expect(fakeCookies.find('fresh')).toHaveLength(1);
    expect(fakeCookies.find('sid')[0]?.value).toBe('logged-in');
    expect(fakeCookies.find('pref')).toEqual([]);
    expect(fakeScripting.local()).toMatchObject({ token: 'new' });
  });

  it('cancels without a result', async () => {
    const { store, controller } = await setup();
    await controller.startRecording();
    controller.cancelRecording();
    expect(store.getState().recording).toBeNull();
    await controller.stopRecording();
    expect(store.getState().recordingResult).toBeNull();
  });
});

describe('tool formats', () => {
  it('imports Playwright localStorage for the open page with one undo', async () => {
    const { store, controller, fakeCookies, fakeScripting } = await setup();
    controller.setScope('localStorage');
    await vi.waitFor(() => expect(store.getState().storage.status).toBe('ready'));
    const origin = store.getState().storage.origin;
    await controller.importCookies(
      [{ name: 'pw', value: '1', domain: 'app.example.com', path: '/' }],
      [
        {
          origin,
          entries: [
            { key: 'token', value: 'from-pw' },
            { key: 'new', value: 'x' }
          ]
        },
        { origin: 'https://elsewhere.test', entries: [{ key: 'a', value: 'b' }] }
      ]
    );
    expect(fakeCookies.find('pw')).toHaveLength(1);
    expect(fakeScripting.local()).toMatchObject({ token: 'from-pw', new: 'x' });
    expect(store.getState().notice?.text).toMatch(
      /Imported 1 cookie and 2 localStorage items\. localStorage for 1 other origin/
    );
    await controller.undo();
    expect(fakeCookies.find('pw')).toEqual([]);
    expect(fakeScripting.local()).toEqual({ theme: 'dark', token: '{"a":1}' });
  });

  it('saves cookies.txt as text and Playwright state as JSON', async () => {
    const { controller, fakeCookies, download } = await setup();
    const cookies = fakeCookies.find('sid');
    await controller.exportCookiesAs('cookies-txt', cookies, 'file');
    const last = () => download.mock.calls.at(-1) as unknown as [string, unknown];
    const [name, data] = last();
    expect(name).toMatch(/^crumble-cookies-.*\.txt$/);
    expect(data).toContain('# Netscape HTTP Cookie File');
    await controller.exportCookiesAs('playwright', cookies, 'file');
    expect(last()[1]).toMatchObject({
      cookies: [{ name: 'sid' }],
      origins: [{ localStorage: expect.arrayContaining([{ name: 'theme', value: 'dark' }]) }]
    });
  });
});

describe('quick toggles', () => {
  it('flips pinned on/off values in place, undoably', async () => {
    const { store, controller, fakeCookies, fakeScripting } = await setup([
      makeCookie({ name: 'beta', domain: 'app.example.com', value: 'True' }),
      makeCookie({ name: 'theme', domain: 'app.example.com', value: 'dark' })
    ]);
    const [beta] = fakeCookies.find('beta');
    controller.toggleCookiePin(beta!);
    await vi.waitFor(() =>
      expect(selectCookieFlags(store.getState()).map((c) => c.name)).toEqual(['beta'])
    );

    await controller.toggleCookieFlag(beta!);
    expect(fakeCookies.find('beta')[0]?.value).toBe('False');
    expect(store.getState().selectedId).toBeNull();
    expect(store.getState().notice).toMatchObject({
      text: '“beta” off: True → False.',
      reload: true
    });
    await controller.undo();
    expect(fakeCookies.find('beta')[0]?.value).toBe('True');

    controller.setScope('localStorage');
    await vi.waitFor(() => expect(store.getState().storage.status).toBe('ready'));
    await controller.saveStorageEntry('debug', '0', null, { select: false });
    await controller.toggleStorageFlag({ key: 'debug', value: '0' });
    expect(fakeScripting.local()).toMatchObject({ debug: '1' });
  });
});

describe('locks', () => {
  const value = (fakeCookies: ReturnType<typeof createFakeCookies>, name: string) =>
    fakeCookies.find(name)[0]?.value;

  it('puts a locked cookie back when the site changes or removes it', async () => {
    const { store, controller, fakeCookies } = await setup();
    const [sid] = fakeCookies.find('sid');
    controller.toggleCookieLock(sid!);
    expect(Object.keys(store.getState().cookieLocks)).toHaveLength(1);

    fakeCookies.external({ ...sid!, value: 'site-wrote' });
    await vi.waitFor(() => expect(value(fakeCookies, 'sid')).toBe('abc'));
    await vi.waitFor(() => expect(store.getState().notice?.text).toBe('Restored locked “sid”.'));
    const [restore, change] = store.getState().timeline;
    expect(restore).toMatchObject({ kind: 'changed', byLock: true, cookie: { value: 'abc' } });
    expect(change).toMatchObject({
      kind: 'changed',
      byCrumble: false,
      cookie: { value: 'site-wrote' }
    });

    fakeCookies.externalRemove(fakeCookies.find('sid')[0]!);
    await vi.waitFor(() => expect(value(fakeCookies, 'sid')).toBe('abc'));
  });

  it('gives up instead of fighting a site that keeps rewriting', async () => {
    const { store, controller, fakeCookies } = await setup();
    const [sid] = fakeCookies.find('sid');
    controller.toggleCookieLock(sid!);
    for (let i = 1; i <= 6; i++) {
      fakeCookies.external({ ...sid!, value: `v${i}` });
      await vi.waitFor(() => expect(['abc', `v${i}`]).toContain(value(fakeCookies, 'sid')));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await vi.waitFor(() => expect(store.getState().cookieLocks).toEqual({}));
    expect(store.getState().notice).toMatchObject({ tone: 'error' });
    expect(store.getState().notice?.text).toMatch(/Unlocked “sid”: the site changed it 6 times/);
    expect(value(fakeCookies, 'sid')).toBe('v6');
  });

  it('follows edits and undo made in Crumble, and ends on delete', async () => {
    const { store, controller, fakeCookies } = await setup();
    const [sid] = fakeCookies.find('sid');
    controller.toggleCookieLock(sid!);
    await controller.saveCookie({ ...sid!, value: 'mine' }, sid!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(value(fakeCookies, 'sid')).toBe('mine');
    expect(Object.values(store.getState().cookieLocks)[0]?.value).toBe('mine');

    await controller.undo();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(value(fakeCookies, 'sid')).toBe('abc');
    expect(Object.values(store.getState().cookieLocks)[0]?.value).toBe('abc');

    await controller.deleteCookies(fakeCookies.find('sid'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fakeCookies.find('sid')).toEqual([]);
    expect(store.getState().cookieLocks).toEqual({});
  });

  it('restores locks that changed while the panel was closed, and drops expired ones', async () => {
    const live = makeCookie({ name: 'sid', domain: 'app.example.com', value: 'changed' });
    const fakeCookies = createFakeCookies([live]);
    const local = createMemoryArea();
    await local.set({
      'crumble.locks.cookies': {
        [getCookieIdentityKey(live)]: { ...live, value: 'locked' },
        'gone|x': { ...live, name: 'old', session: false, expirationDate: 1 }
      }
    });
    const store = createStore(createInitialState());
    const controller = createAppController(store, {
      cookies: createCookieService(fakeCookies.api, () => undefined, immediate),
      tabs: createTabService(createFakeTabs().api, undefined),
      pageStorage: createPageStorageService(createFakeScripting({}).api),
      persistence: createPersistence(local, createMemoryArea()),
      download: vi.fn(async () => true),
      copy: vi.fn(async () => true),
      now: () => 1_800_000_000_000
    });
    await controller.start();
    expect(fakeCookies.find('sid')[0]?.value).toBe('locked');
    expect(fakeCookies.find('old')).toEqual([]);
    expect(Object.keys(store.getState().cookieLocks)).toEqual([getCookieIdentityKey(live)]);
  });
});

describe('reset presets', () => {
  it('fresh visit clears the site and one undo restores it all', async () => {
    const { store, controller, fakeCookies, fakeScripting } = await setup();
    const [sid] = fakeCookies.find('sid');
    controller.toggleCookieLock(sid!);
    const plan = await controller.previewReset('fresh', false);
    expect(plan?.cookies.map((c) => c.name).sort()).toEqual(['pref', 'sid']);
    expect(plan?.localStorage).toHaveLength(2);

    await controller.runReset(plan!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fakeCookies.find('sid')).toEqual([]);
    expect(fakeCookies.find('pref')).toEqual([]);
    expect(fakeCookies.find('other')).toHaveLength(1);
    expect(fakeScripting.local()).toEqual({});
    expect(store.getState().cookieLocks).toEqual({});
    expect(store.getState().notice).toMatchObject({
      text: 'Fresh visit on example.com: cleared 4 items.',
      reload: true
    });

    await controller.undo();
    expect(fakeCookies.find('sid')).toHaveLength(1);
    expect(fakeCookies.find('pref')).toHaveLength(1);
    expect(fakeScripting.local()).toEqual({ theme: 'dark', token: '{"a":1}' });
  });

  it('never clears storage in a tab other than the one previewed', async () => {
    const { controller, fakeScripting } = await setup();
    const plan = await controller.previewReset('fresh', false);
    expect(plan?.tabId).toBeTypeOf('number');
    // As if the panel had moved to another tab of the same site meanwhile.
    await controller.runReset({ ...plan!, tabId: plan!.tabId! + 1 });
    expect(fakeScripting.local()).toEqual({ theme: 'dark', token: '{"a":1}' });
  });

  it('log out keeps cookies with an expiry date', async () => {
    const { controller, fakeCookies } = await setup();
    const plan = await controller.previewReset('logout', false);
    expect(plan?.cookies.map((c) => c.name)).toEqual(['sid']);
    await controller.runReset(plan!);
    expect(fakeCookies.find('sid')).toEqual([]);
    expect(fakeCookies.find('pref')).toHaveLength(1);
  });
});

describe('settings', () => {
  it('reload prompt off drops the Reload page offer; Activity size trims', async () => {
    const { store, controller, fakeCookies } = await setup();
    const [sid] = fakeCookies.find('sid');
    await controller.saveCookie({ ...sid!, value: 'x' }, sid!);
    expect(store.getState().notice?.reload).toBe(true);
    controller.updateSettings({ reloadPrompt: false });
    await controller.saveCookie({ ...sid!, value: 'y' }, { ...sid!, value: 'x' });
    expect(store.getState().notice?.reload).toBeUndefined();

    for (let i = 0; i < 120; i += 1) {
      fakeCookies.external({ ...sid!, value: `v${i}` });
    }
    await vi.waitFor(() => expect(store.getState().timeline.length).toBeGreaterThan(100));
    controller.updateSettings({ timelineSize: 100 });
    expect(store.getState().timeline).toHaveLength(100);
  });
});

describe('live storage', () => {
  it('watches the open list and refreshes quietly when the page changes it', async () => {
    const { store, controller, fakeScripting, watch } = await setup();
    controller.setScope('localStorage');
    await vi.waitFor(() => expect(store.getState().storage.status).toBe('ready'));
    const tabId = store.getState().tab.id!;
    expect(watch.state.watched).toBe(tabId);

    fakeScripting.pageSet('local', 'cart', '3');
    fakeScripting.pageSet('local', 'theme', 'light');
    watch.trigger(tabId, 'localStorage');
    watch.trigger(tabId, 'localStorage');
    await vi.waitFor(() =>
      expect(
        store
          .getState()
          .storage.entries.map((e) => e.key)
          .sort()
      ).toEqual(['cart', 'theme', 'token'])
    );
    expect(store.getState().storage.status).toBe('ready');
    expect(Object.keys(store.getState().storageChangedAt).sort()).toEqual(['cart', 'theme']);

    // Another tab's signal, or the other area, is ignored.
    fakeScripting.pageSet('local', 'ignored', '1');
    watch.trigger(tabId + 1, 'localStorage');
    watch.trigger(tabId, 'sessionStorage');
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(store.getState().storage.entries.some((e) => e.key === 'ignored')).toBe(false);

    controller.setScope('cookies');
    expect(watch.state.watched).toBeNull();
  });
});

describe('site data (Data tab)', () => {
  function fakeSiteData(initial: DbInfo[]) {
    let databases = initial;
    const service: SiteDataService = {
      databases: async () => ({ origin: 'https://app.example.com', databases }),
      caches: async () => {
        throw new Error('Cache Storage needs a secure page (https or localhost).');
      },
      records: async () => ({
        total: 0,
        records: [],
        more: false,
        next: 0,
        partial: false,
        scanned: 0
      }),
      record: async () => ({ key: '', value: '', truncated: false, length: 0 }),
      cacheEntries: async () => ({ total: 0, matched: 0, entries: [] }),
      cacheResponse: async () => {
        throw new Error('none');
      }
    };
    return { service, set: (next: DbInfo[]) => (databases = next) };
  }
  const store = { name: 'orders', keyPath: 'id', autoIncrement: false, indexes: [], count: 2 };

  it('reads both kinds; one failing still shows the other, with its reason', async () => {
    const fake = fakeSiteData([{ name: 'shop', version: 1, stores: [store] }]);
    const { controller, store: app } = await setup(undefined, fake.service);
    controller.setScope('siteData');
    await vi.waitFor(() => expect(app.getState().siteData.status).toBe('ready'));
    expect(app.getState().siteData.databases).toHaveLength(1);
    expect(app.getState().siteData.cacheError).toMatch(/secure page/);
    expect(app.getState().siteData.kind).toBe('idb');
  });

  it('reading again leaves a store that no longer exists', async () => {
    const fake = fakeSiteData([{ name: 'shop', version: 1, stores: [store] }]);
    const { controller, store: app } = await setup(undefined, fake.service);
    controller.setScope('siteData');
    await vi.waitFor(() => expect(app.getState().siteData.status).toBe('ready'));
    controller.siteData.open({ kind: 'store', db: 'shop', store });
    controller.siteData.open({
      kind: 'record',
      db: 'shop',
      store,
      record: { position: 0, key: '1', keyId: 'n:1', preview: '{}', size: 2 }
    });
    // Still there: the path stays.
    await controller.siteData.load();
    expect(app.getState().siteData.path).toHaveLength(2);
    // The site deleted it: back to the overview.
    fake.set([]);
    await controller.siteData.load();
    expect(app.getState().siteData.path).toEqual([]);
  });

  it('switching kind or level clears a search that meant something else', async () => {
    const fake = fakeSiteData([{ name: 'shop', version: 1, stores: [store] }]);
    const { controller, store: app } = await setup(undefined, fake.service);
    controller.setScope('siteData');
    await vi.waitFor(() => expect(app.getState().siteData.status).toBe('ready'));
    controller.setSearch('ord');
    controller.siteData.open({ kind: 'store', db: 'shop', store });
    expect(app.getState().search).toBe('');
    controller.setSearch('42');
    controller.siteData.setKind('cache');
    expect(app.getState().search).toBe('');
    expect(app.getState().siteData.path).toEqual([]);
    // A name search in the overview carries over to the other kind.
    controller.setSearch('v1');
    controller.siteData.setKind('idb');
    expect(app.getState().search).toBe('v1');
  });
});
