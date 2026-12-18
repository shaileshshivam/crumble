// @vitest-environment jsdom
//
// Drives the real side panel (React shell + legacy controller) against an
// in-memory fake of chrome.cookies that follows Chrome's host-only and
// partition rules. Guards the controller, which is not type-checked.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeCookie = chrome.cookies.Cookie;

const TAB_URL = 'https://app.example.com/dashboard';

function cookieKey(c: Pick<FakeCookie, 'storeId' | 'domain' | 'path' | 'name' | 'partitionKey'>) {
  return [c.storeId || '0', c.domain, c.path || '/', c.name, c.partitionKey?.topLevelSite || ''].join('|');
}

function makeCookieJar(initial: Partial<FakeCookie>[]) {
  const jar = new Map<string, FakeCookie>();
  const setCalls: chrome.cookies.SetDetails[] = [];
  const removeCalls: chrome.cookies.CookieDetails[] = [];

  const add = (c: Partial<FakeCookie>) => {
    const cookie = {
      path: '/',
      secure: true,
      httpOnly: false,
      sameSite: 'lax',
      session: true,
      storeId: '0',
      hostOnly: false,
      value: '',
      ...c
    } as FakeCookie;
    jar.set(cookieKey(cookie), cookie);
    return cookie;
  };
  initial.forEach(add);

  const cookies = {
    getAll(details: chrome.cookies.GetAllDetails, callback: (c: FakeCookie[]) => void) {
      const all = [...jar.values()];
      callback(details.partitionKey ? all : all.filter((c) => !c.partitionKey));
    },
    async set(details: chrome.cookies.SetDetails) {
      setCalls.push(details);
      const url = new URL(details.url);
      const hostOnly = !details.domain;
      return add({
        name: details.name || '',
        value: details.value || '',
        domain: hostOnly ? url.hostname : `.${details.domain!.replace(/^\./, '')}`,
        hostOnly,
        path: details.path || '/',
        secure: Boolean(details.secure),
        httpOnly: Boolean(details.httpOnly),
        sameSite: (details.sameSite || 'unspecified') as chrome.cookies.SameSiteStatus,
        storeId: details.storeId || '0',
        ...(details.partitionKey ? { partitionKey: details.partitionKey } : {})
      });
    },
    async remove(details: chrome.cookies.CookieDetails) {
      removeCalls.push(details);
      const url = new URL(details.url);
      for (const [key, c] of jar) {
        const host = c.domain.replace(/^\./, '');
        const hostMatches = c.hostOnly ? url.hostname === host : url.hostname.endsWith(host);
        const samePartition =
          (c.partitionKey?.topLevelSite || '') === (details.partitionKey?.topLevelSite || '');
        if (c.name === details.name && hostMatches && samePartition && url.pathname.startsWith(c.path)) {
          jar.delete(key);
          return { name: c.name, url: details.url, storeId: c.storeId };
        }
      }
      return null;
    }
  };

  return { jar, setCalls, removeCalls, cookies };
}

function installChrome(cookies: ReturnType<typeof makeCookieJar>['cookies']) {
  const listener = { addListener: vi.fn() };
  vi.stubGlobal('chrome', {
    runtime: { lastError: undefined, getManifest: () => ({ content_scripts: [] }) },
    tabs: {
      query: (_q: unknown, cb: (tabs: chrome.tabs.Tab[]) => void) =>
        cb([{ id: 1, url: TAB_URL, active: true } as chrome.tabs.Tab]),
      onActivated: listener,
      onUpdated: listener,
      sendMessage: vi.fn()
    },
    windows: { onFocusChanged: listener, WINDOW_ID_NONE: -1 },
    cookies
  });
}

let root: Root | null = null;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mountPanel() {
  vi.resetModules();
  const { App } = await import('./App');
  const { initializeSidePanelApp } = await import('./panel-controller');
  const container = document.createElement('div');
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<App />);
  });
  initializeSidePanelApp();
}

function cardNames(): string[] {
  return [...document.querySelectorAll('#current-domain-cookies .cookie-name')].map(
    (el) => el.textContent || ''
  );
}

function cardFor(name: string): HTMLElement {
  const card = [...document.querySelectorAll<HTMLElement>('#current-domain-cookies .cookie-item')].find(
    (el) => el.querySelector('.cookie-name')?.textContent === name
  );
  if (!card) throw new Error(`No card for ${name}`);
  return card;
}

function input(id: string): HTMLInputElement {
  return document.getElementById(id) as HTMLInputElement;
}

async function submitCookieForm() {
  const form = document.getElementById('cookie-form') as HTMLFormElement;
  form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}

describe('side panel cookie flows', () => {
  beforeEach(() => {
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {}
    }));
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    // The controller delegates clicks on <body>; swap in a fresh body so a
    // previous test's controller cannot react to this test's clicks.
    document.body.replaceWith(document.createElement('body'));
    vi.unstubAllGlobals();
  });

  it('shows only cookies the browser would send to this host, plus partitioned ones', async () => {
    const { cookies } = makeCookieJar([
      { name: 'own', domain: 'app.example.com', hostOnly: true },
      { name: 'shared', domain: '.example.com' },
      { name: 'parent-host-only', domain: 'example.com', hostOnly: true },
      {
        name: 'embed',
        domain: 'widget.test',
        hostOnly: true,
        partitionKey: { topLevelSite: 'https://example.com' }
      }
    ]);
    installChrome(cookies);
    await mountPanel();

    await vi.waitFor(() => expect(cardNames().sort()).toEqual(['embed', 'own', 'shared']));
    expect(cardFor('embed').textContent).toContain('Partitioned');
    expect(cardFor('own').textContent).toContain('Host-only');
  });

  it('editing a host-only cookie keeps it host-only', async () => {
    const { cookies, jar, setCalls } = makeCookieJar([
      { name: 'own', value: 'old', domain: 'app.example.com', hostOnly: true }
    ]);
    installChrome(cookies);
    await mountPanel();
    await vi.waitFor(() => expect(cardNames()).toEqual(['own']));

    (cardFor('own').querySelector('.edit-cookie') as HTMLElement).click();
    expect(input('cookie-form-hostOnly').checked).toBe(true);
    input('cookie-form-value').value = 'new';
    await submitCookieForm();

    await vi.waitFor(() => expect(setCalls).toHaveLength(1));
    expect('domain' in setCalls[0]!).toBe(false);
    await vi.waitFor(() => expect([...jar.values()].map((c) => [c.name, c.value, c.hostOnly])).toEqual([
      ['own', 'new', true]
    ]));
  });

  it('renaming a cookie replaces it instead of duplicating it', async () => {
    const { cookies, jar } = makeCookieJar([{ name: 'before', value: 'v', domain: '.example.com' }]);
    installChrome(cookies);
    await mountPanel();
    await vi.waitFor(() => expect(cardNames()).toEqual(['before']));

    (cardFor('before').querySelector('.edit-cookie') as HTMLElement).click();
    input('cookie-form-name').value = 'after';
    await submitCookieForm();

    await vi.waitFor(() => expect([...jar.values()].map((c) => c.name)).toEqual(['after']));
    await vi.waitFor(() => expect(cardNames()).toEqual(['after']));
  });

  it('deleting a partitioned cookie targets its partition', async () => {
    const { cookies, jar, removeCalls } = makeCookieJar([
      {
        name: 'embed',
        domain: 'widget.test',
        hostOnly: true,
        partitionKey: { topLevelSite: 'https://example.com' }
      }
    ]);
    installChrome(cookies);
    await mountPanel();
    await vi.waitFor(() => expect(cardNames()).toEqual(['embed']));

    (cardFor('embed').querySelector('.delete-cookie') as HTMLElement).click();

    await vi.waitFor(() => expect(jar.size).toBe(0));
    expect(removeCalls[0]!.partitionKey).toEqual({ topLevelSite: 'https://example.com' });
  });
});

describe('value inspection', () => {
  beforeEach(() => {
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {}
    }));
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.replaceWith(document.createElement('body'));
    vi.unstubAllGlobals();
  });

  it('offers a JWT inspect button and opens the decoded payload', async () => {
    const b64url = (text: string) => Buffer.from(text).toString('base64url');
    const token = `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url('{"sub":"user-7","plan":"pro"}')}.c2ln`;
    const { cookies } = makeCookieJar([
      { name: 'auth', value: token, domain: 'app.example.com', hostOnly: true },
      { name: 'plain', value: 'hello', domain: 'app.example.com', hostOnly: true }
    ]);
    installChrome(cookies);
    await mountPanel();
    await vi.waitFor(() => expect(cardNames().sort()).toEqual(['auth', 'plain']));

    expect(cardFor('plain').querySelector('.json-open-btn')).toBeNull();
    const inspect = cardFor('auth').querySelector('.json-open-btn') as HTMLElement;
    expect(inspect.textContent).toContain('JWT');

    await act(async () => {
      inspect.click();
    });

    await vi.waitFor(() =>
      expect(document.querySelector('[role="tree"]')?.getAttribute('aria-label')).toBe('auth JWT payload')
    );
    expect(document.getElementById('json-view-tree')?.textContent).toContain('"user-7"');
  });
});
