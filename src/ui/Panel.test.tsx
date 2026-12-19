// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../core/store';
import type { SiteDataService } from '../services/site-data';
import { createCookieService } from '../services/cookies';
import { createPageStorageService } from '../services/page-storage';
import { createPersistence } from '../services/persistence';
import { createTabService } from '../services/tabs';
import { createInitialState } from '../state/app-state';
import { createAppController } from '../state/controller';
import {
  createFakeCookies,
  createFakePermissions,
  createFakeScripting,
  createFakeTabs,
  createMemoryArea,
  immediate,
  makeCookie
} from '../test/fakes';
import { createPermissionService } from '../services/permissions';
import { AppProvider } from './context';
import { Panel } from './Panel';

const b64url = (text: string) => Buffer.from(text).toString('base64url');
const JWT = `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url('{"sub":"user-7","plan":"pro"}')}.c2ln`;

let clipboard: string[] = [];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  clipboard = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void clipboard.push(text) }
  });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {}
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderPanel(options: { granted?: string[]; siteData?: SiteDataService } = {}) {
  const fakeCookies = createFakeCookies([
    makeCookie({
      name: 'auth',
      domain: 'app.example.com',
      value: JWT,
      secure: true,
      httpOnly: true
    }),
    makeCookie({
      name: 'theme',
      domain: '.example.com',
      value: 'dark',
      expirationDate: 4_000_000_000,
      secure: true
    }),
    makeCookie({ name: 'elsewhere', domain: 'other.com', value: '1' })
  ]);
  const fakeScripting = createFakeScripting({
    0: { origin: 'https://app.example.com', local: [{ key: 'prefs', value: '{"dense":true}' }] }
  });
  const download = vi.fn(async () => true);
  const permissions = createFakePermissions(options.granted ?? ['<all_urls>']);
  const store = createStore(createInitialState());
  const tabs = createFakeTabs();
  const controller = createAppController(store, {
    cookies: createCookieService(fakeCookies.api, () => undefined, immediate),
    tabs: createTabService(tabs.api, undefined),
    pageStorage: createPageStorageService(fakeScripting.api),
    persistence: createPersistence(createMemoryArea(), createMemoryArea()),
    permissions: createPermissionService(permissions.api),
    ...(options.siteData ? { siteData: options.siteData } : {}),
    download,
    copy: async (text) => {
      clipboard.push(text);
      return true;
    }
  });
  render(
    <AppProvider store={store} controller={controller}>
      <Panel />
    </AppProvider>
  );
  await act(async () => {
    await controller.start();
  });
  return { store, controller, fakeCookies, fakeScripting, download, permissions, tabs };
}

const rowNames = () => [...document.querySelectorAll('.p-row-name')].map((el) => el.textContent);
const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('panel', () => {
  it('lists the site’s cookies with detected value types', async () => {
    await renderPanel();
    expect(rowNames()).toEqual(['auth', 'theme']);
    expect(within(row('auth')).getByText('JWT')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Cookies/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('opens a cookie, shows the decoded JWT, and copies in other formats', async () => {
    await renderPanel();
    fireEvent.click(row('auth'));
    await screen.findByRole('tree', { name: 'auth JWT payload' });
    expect(screen.getByText('"user-7"')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Header' }));
    await waitFor(() => expect(clipboard).toContain(`Cookie: auth=${JWT}`));
    fireEvent.click(screen.getByRole('button', { name: 'Copy domain' }));
    await waitFor(() => expect(clipboard).toContain('app.example.com'));

    fireEvent.click(screen.getByRole('button', { name: /Cookies/ }));
    expect(screen.queryByRole('tree')).toBeNull();
  });

  it('edits a cookie and undoes the edit from the toast', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(row('theme'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const value = screen.getByLabelText('Value');
    fireEvent.change(value, { target: { value: 'light' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(fakeCookies.find('theme')[0]?.value).toBe('light'));
    expect(fakeCookies.find('theme')[0]?.domain).toBe('.example.com');

    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Undo/ }));
    });
    await waitFor(() => expect(fakeCookies.find('theme')[0]?.value).toBe('dark'));
  });

  it('validates a new cookie before saving it', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Add cookie' }));
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('form', { name: 'Add cookie' })).getByRole('button', {
          name: 'Add cookie'
        })
      );
    });
    expect(await screen.findByText('Enter a name.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '__Host-x' } });
    // Defaults on an https page already satisfy __Host-; turning Secure off breaks it.
    fireEvent.click(screen.getByRole('checkbox', { name: /Secure/ }));
    expect(await screen.findByText(/“__Host-” cookies need Secure/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Secure/ }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'v' } });
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('form', { name: 'Add cookie' })).getByRole('button', {
          name: 'Add cookie'
        })
      );
    });
    await waitFor(() =>
      expect(fakeCookies.find('__Host-x')[0]).toMatchObject({
        hostOnly: true,
        secure: true,
        domain: 'app.example.com'
      })
    );
  });

  it('bulk-deletes through the menu with a confirmation', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete 2 shown cookies/ }));
    const dialog = await screen.findByRole('dialog', {
      name: /Delete 2 cookies on app.example.com/
    });
    expect(within(dialog).getByText('auth')).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 2' }));
    });
    await waitFor(() => expect(fakeCookies.list().map((c) => c.name)).toEqual(['elsewhere']));
    expect(await screen.findByText('Deleted 2 cookies.')).toBeTruthy();
  });

  it('filters from the command palette', async () => {
    await renderPanel();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = await screen.findByRole('combobox', { name: 'Command' });
    fireEvent.change(input, { target: { value: 'session cookies' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(rowNames()).toEqual(['auth']));
    expect(screen.getByRole('button', { name: /Session/, pressed: true })).toBeTruthy();
  });

  it('shows and edits local storage', async () => {
    const { fakeScripting } = await renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /Local/ }));
    await waitFor(() => expect(rowNames()).toEqual(['prefs']));
    expect(within(row('prefs')).getByText('JSON')).toBeTruthy();

    fireEvent.click(row('prefs'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: '{"dense":false}' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(fakeScripting.local()).toEqual({ prefs: '{"dense":false}' }));
  });

  it('updates live when the site sets a cookie', async () => {
    const { fakeCookies } = await renderPanel();
    act(() =>
      fakeCookies.external(makeCookie({ name: 'fresh', domain: 'app.example.com', value: 'x' }))
    );
    await waitFor(() => expect(rowNames()).toContain('fresh'));
    expect(document.querySelector('.p-row[data-id*="fresh"] .p-row-flash')).toBeTruthy();
  });

  it('masks values everywhere when masking is on', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Mask values' }));
    expect(screen.queryByText('dark')).toBeNull();
    // Values hide behind one fixed bar per row; the type isn't secret.
    expect(screen.getAllByRole('img', { name: 'Value hidden' })).toHaveLength(2);
    expect(within(row('auth')).getByText('JWT')).toBeTruthy();
    fireEvent.click(row('theme'));
    expect(screen.getByRole('button', { name: 'Reveal' })).toBeTruthy();
  });

  it('imports pasted cookies', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import…' }));
    fireEvent.change(screen.getByLabelText('Text to import'), {
      target: {
        value: JSON.stringify([
          { name: 'imported', value: '1', domain: 'app.example.com', path: '/' }
        ])
      }
    });
    expect(screen.getByText('1 cookies')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    });
    await waitFor(() => expect(fakeCookies.find('imported')).toHaveLength(1));
  });

  it('supports keyboard navigation and copy from the list', async () => {
    await renderPanel();
    const search = screen.getByRole('searchbox', { name: 'Search' });
    search.focus();
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('auth'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('theme'));
    fireEvent.keyDown(document.activeElement!, { key: 'c' });
    await waitFor(() => expect(clipboard).toContain('dark'));
  });

  it('asks for site access when the site isn’t allowed yet', async () => {
    const { permissions } = await renderPanel({ granted: [] });
    expect(screen.getByText('Allow Crumble to read app.example.com?')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Allow on this site' }));
    });
    expect(permissions.requests).toEqual([['*://*.example.com/*']]);
    await waitFor(() => expect(screen.queryByText(/Allow Crumble to read/)).toBeNull());
    expect(await screen.findByText('Crumble can now read app.example.com.')).toBeTruthy();
  });

  it('saves, compares, applies and deletes a profile', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Profiles…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    expect(within(dialog).getByText('No profiles yet.')).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Profile name'), {
      target: { value: 'Logged in' }
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    });
    expect(await within(dialog).findByText('Logged in')).toBeTruthy();
    expect(within(dialog).getByText(/2 cookies · 1 storage/)).toBeTruthy();

    // Change the site, then compare and apply.
    await act(async () => {
      await fakeCookies.api.remove({ url: 'https://app.example.com/', name: 'auth' });
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Compare' }));
    });
    expect(await within(dialog).findByText('missing')).toBeTruthy();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    });
    await waitFor(() => expect(fakeCookies.find('auth')).toHaveLength(1));
    expect(await screen.findByText(/Applied “Logged in”/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Profiles…' }));
    const again = await screen.findByRole('dialog', { name: 'Profiles' });
    fireEvent.click(within(again).getByRole('button', { name: 'Delete' }));
    await act(async () => {
      fireEvent.click(within(again).getByRole('button', { name: 'Confirm delete' }));
    });
    expect(await within(again).findByText('No profiles yet.')).toBeTruthy();
  });

  it('won’t import web storage into cookies', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import…' }));
    fireEvent.change(screen.getByLabelText('Text to import'), {
      target: { value: '[{"key":"a","value":"1"}]' }
    });
    expect(screen.getByText(/Switch to Local or Session first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Text to import'), { target: { value: '{bad' } });
    expect(screen.getByText(/Not JSON or a cookies.txt file/)).toBeTruthy();
  });

  it('names the warning on the row and explains the filter', async () => {
    const { fakeCookies } = await renderPanel();
    await act(async () => {
      await fakeCookies.api.set({
        url: 'http://app.example.com/',
        name: 'session_id',
        value: 'abc',
        sameSite: 'unspecified'
      });
    });
    const tag = await within(row('session_id')).findByText('Not Secure');
    expect(tag.getAttribute('title')).toMatch(/unencrypted http/);
    fireEvent.click(screen.getByRole('button', { name: /Warnings/ }));
    expect(screen.getByText(/sends over plain HTTP/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^theme/ })).toBeNull();

    // One-click fix on an HTTPS page, through the normal undoable save.
    fireEvent.click(row('session_id'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mark Secure' }));
    });
    await waitFor(() => expect(fakeCookies.find('session_id')[0]?.secure).toBe(true));
    expect(await screen.findByText(/Saved “session_id”/)).toBeTruthy();
  });

  it('groups All sites by site, with collapse, search counts and site actions', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'All sites' }));
    const groups = await screen.findByRole('list', { name: 'Cookies by site' });
    const toggles = within(groups).getAllByRole('button', { expanded: true });
    expect(toggles.map((t) => t.querySelector('.p-group-site')?.textContent)).toEqual([
      'example.com',
      'other.com'
    ]);
    expect(within(toggles[0]!).getByText('This tab')).toBeTruthy();
    expect(screen.getByTitle('2 sites · 3 cookies')).toBeTruthy();

    // Collapse with a click, expand with the keyboard.
    fireEvent.click(toggles[0]!);
    expect(screen.queryByRole('list', { name: 'example.com cookies' })).toBeNull();
    fireEvent.keyDown(toggles[0]!, { key: 'ArrowRight' });
    expect(screen.getByRole('list', { name: 'example.com cookies' })).toBeTruthy();

    // Search narrows sites and shows "n of total".
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'theme' } });
    expect(screen.queryByText('other.com')).toBeNull();
    expect(screen.getByText('1 of 2')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });

    // Per-site actions.
    fireEvent.click(screen.getByRole('button', { name: 'Actions for other.com' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete 1 cookie…' }));
    expect(
      await screen.findByRole('dialog', { name: 'Delete 1 cookie from other.com?' })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Back to one flat list.
    fireEvent.click(screen.getByRole('button', { name: 'Group by site' }));
    expect(screen.queryByRole('list', { name: 'Cookies by site' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Cookies' })).toBeTruthy();
  });

  it('breaks a multi-site delete down by site', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'All sites' }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete 3 shown cookies/ }));
    expect(await screen.findByText('example.com 2 · other.com 1')).toBeTruthy();
  });

  it('offers to reload the page after a change', async () => {
    const { tabs } = await renderPanel();
    fireEvent.click(row('theme'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete theme' }));
    });
    const toast = await screen.findByRole('status');
    expect(within(toast).getByRole('button', { name: /Undo/ })).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(toast).getByRole('button', { name: 'Reload page' }));
    });
    expect(tabs.reloads).toEqual([1]);
  });

  it('shows cookie activity and opens a changed cookie', async () => {
    const { fakeCookies } = await renderPanel();
    expect(screen.getByRole('button', { name: 'Activity' })).toBeTruthy();
    await act(async () => {
      fakeCookies.external(
        makeCookie({ name: 'from_site', domain: 'app.example.com', value: 'hi' })
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Activity, new changes' }));
    const sheet = await screen.findByRole('region', { name: 'Activity' });
    const list = within(sheet).getByRole('list', { name: 'Cookie changes' });
    expect(within(list).getByText('Added')).toBeTruthy();
    expect(within(list).getByText('hi')).toBeTruthy();
    // Seen once opened.
    expect(screen.getByRole('button', { name: 'Activity' })).toBeTruthy();

    fireEvent.click(within(list).getByRole('button', { name: 'from_site' }));
    expect(await screen.findByRole('region', { name: 'Details' })).toBeTruthy();
  });

  it('records changes and shows what changed', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Record changes' }));
    });
    expect(screen.getByText(/Recording from/)).toBeTruthy();
    await act(async () => {
      fakeCookies.external(
        makeCookie({ name: 'session_id', domain: 'app.example.com', value: 's1' })
      );
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    });
    const sheet = await screen.findByRole('region', { name: 'Recording' });
    const list = within(sheet).getByRole('list', { name: 'Cookies changes' });
    expect(within(list).getByText('session_id')).toBeTruthy();
    expect(within(list).getByText('Added')).toBeTruthy();
    expect(screen.queryByText(/Recording from/)).toBeNull();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Restore start…' }));
    await act(async () => {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Restore' }));
    });
    expect(fakeCookies.find('session_id')).toEqual([]);
  });

  it('explains which cookies a request carries', async () => {
    await renderPanel();
    fireEvent.click(row('theme'));
    expect(screen.getByText('Sent with its requests')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check another request' }));

    const sheet = await screen.findByRole('region', { name: 'Will it be sent?' });
    expect(within(sheet).getByRole('textbox', { name: 'Request URL' })).toHaveProperty(
      'value',
      'https://app.example.com/home'
    );
    const sent = within(sheet).getByRole('region', { name: 'Sent' });
    expect(within(sent).getByRole('button', { name: 'auth' })).toBeTruthy();
    expect(within(sent).getByRole('button', { name: 'theme' })).toBeTruthy();

    // Over plain http, Secure cookies stay home.
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Request URL' }), {
      target: { value: 'http://app.example.com/home' }
    });
    const notSent = within(sheet).getByRole('region', { name: 'Not sent' });
    expect(within(notSent).getAllByText('Secure, but the URL is not HTTPS')).toHaveLength(2);
    expect(within(sheet).getByText('No cookies go with this request.')).toBeTruthy();

    fireEvent.click(within(sheet).getByRole('radio', { name: 'Embedded' }));
    expect(within(sheet).getByRole('textbox', { name: 'Page that embeds it' })).toBeTruthy();
  });

  it('shows sizes against the browser limits', async () => {
    await renderPanel();
    fireEvent.click(row('theme'));
    expect(screen.getByText('9 B of 4.0 KB limit')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Size and limits' }));
    const sheet = await screen.findByRole('region', { name: 'Size and limits' });
    // auth=<JWT>; theme=dark on https://app.example.com/home
    expect(within(sheet).getByText(/2 cookies on requests to app\.example\.com/)).toBeTruthy();
    const sites = within(sheet).getByRole('region', { name: 'Sites' });
    expect(within(sites).getByText('example.com')).toBeTruthy();
    expect(within(sites).getByText('This site')).toBeTruthy();
    expect(within(sheet).getAllByRole('meter').length).toBeGreaterThan(3);
  });

  it('imports cookies.txt and exports for other tools', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Text to import' }), {
      target: {
        value: '# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tTRUE\t0\tfrom_curl\tyes\n'
      }
    });
    expect(screen.getByText('cookies.txt: 1 cookie')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    });
    expect(fakeCookies.find('from_curl')[0]).toMatchObject({
      domain: '.example.com',
      secure: true
    });

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Export \d+ cookies…$/ }));
    fireEvent.click(screen.getByRole('radio', { name: /cookies\.txt/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(clipboard.at(-1)).toContain('\tfrom_curl\tyes');
  });

  it('shows pinned on/off values as switches', async () => {
    const { fakeCookies } = await renderPanel();
    await act(async () => {
      fakeCookies.external(makeCookie({ name: 'beta_ui', domain: 'app.example.com', value: 'on' }));
    });
    fireEvent.click(row('beta_ui'));
    expect(screen.getByRole('switch', { name: 'Turn off' })).toBeTruthy();
    expect(screen.getByText(/pin it for a switch above the list/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pin to top' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }));

    const strip = await screen.findByRole('region', { name: 'Toggles' });
    const toggle = within(strip).getByRole('switch', { name: 'beta_ui' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(fakeCookies.find('beta_ui')[0]?.value).toBe('off');
    expect(
      within(strip).getByRole('switch', { name: 'beta_ui' }).getAttribute('aria-checked')
    ).toBe('false');
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull();
  });

  it('locks and unlocks a cookie from its detail', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(row('theme'));
    fireEvent.click(screen.getByRole('button', { name: 'Lock value' }));
    expect(screen.getByText(/Locked at this value/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }));
    expect(within(row('theme')).getByText('Locked')).toBeTruthy();

    // The site changes it; Crumble puts it back.
    const [theme] = fakeCookies.find('theme');
    await act(async () => {
      fakeCookies.external({ ...theme!, value: 'light' });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fakeCookies.find('theme')[0]?.value).toBe('dark');

    fireEvent.click(row('theme'));
    fireEvent.click(screen.getByRole('button', { name: 'Unlock value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }));
    expect(within(row('theme')).queryByText('Locked')).toBeNull();
  });

  it('previews and runs a fresh visit', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Fresh visit on/ }));
    const dialog = await screen.findByRole('dialog');
    const cookies = await within(dialog).findByRole('region', { name: 'Cookies' });
    expect(within(cookies).getByText('auth')).toBeTruthy();
    expect(within(cookies).getByText('theme')).toBeTruthy();
    expect(within(cookies).queryByText('elsewhere')).toBeNull();
    const clear = within(dialog).getByRole('button', { name: /^Clear \d+$/ });
    await act(async () => {
      fireEvent.click(clear);
    });
    expect(fakeCookies.find('auth')).toEqual([]);
    expect(fakeCookies.find('elsewhere')).toHaveLength(1);
    expect(screen.getByText(/Fresh visit on example\.com: cleared/)).toBeTruthy();
  });

  it('filters with query syntax, shows chips and explains mistakes', async () => {
    await renderPanel();
    const search = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(search, { target: { value: 'type:jwt' } });
    expect(row('auth')).toBeTruthy();
    expect(screen.queryByText('theme')).toBeNull();
    const filters = screen.getByRole('list', { name: 'Filters' });
    expect(within(filters).getByText('type:jwt')).toBeTruthy();

    fireEvent.click(within(filters).getByRole('button', { name: 'Remove type:jwt' }));
    expect((search as HTMLInputElement).value).toBe('');
    expect(row('theme')).toBeTruthy();

    // A typo explains itself, and the rest of the query still applies.
    fireEvent.change(search, { target: { value: 'nmae:x is:httponly' } });
    expect(screen.getByText('Unknown filter “nmae:”. Did you mean “name:”?')).toBeTruthy();
    expect(row('auth')).toBeTruthy();
    expect(screen.queryByText('theme')).toBeNull();
  });

  it('suggests sites while typing site:', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'All sites' }));
    const search = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(search, { target: { value: 'site:oth' } });
    const sites = screen.getByRole('group', { name: 'Sites' });
    fireEvent.click(within(sites).getByRole('button', { name: 'other.com' }));
    expect((search as HTMLInputElement).value).toBe('site:other.com ');
    expect(row('elsewhere')).toBeTruthy();
    expect(screen.queryByText('auth')).toBeNull();
  });

  it('transforms values, checks JSON and undoes a transform', async () => {
    await renderPanel();
    fireEvent.click(row('theme'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const value = screen.getByLabelText<HTMLTextAreaElement>('Value');
    const tools = screen.getByRole('group', { name: 'Transform value' });

    fireEvent.change(value, { target: { value: '{"a": 1' } });
    expect(screen.getByText(/^Not valid JSON/)).toBeTruthy();
    expect(value.getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(value, { target: { value: '{"a":1}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Format' }));
    expect(value.value).toBe('{\n  "a": 1\n}');
    fireEvent.click(within(tools).getByRole('button', { name: 'Base64 encode' }));
    expect(value.value).toBe(btoa('{\n  "a": 1\n}'));
    fireEvent.click(within(tools).getByRole('button', { name: 'Base64 decode' }));
    expect(value.value).toBe('{\n  "a": 1\n}');
    fireEvent.click(within(tools).getByRole('button', { name: 'URL encode' }));
    expect(value.value).toContain('%7B');
    fireEvent.click(within(tools).getByRole('button', { name: 'URL decode' }));
    fireEvent.click(within(tools).getByRole('button', { name: 'Undo' }));
    expect(value.value).toContain('%7B');
  });

  it('edits a JWT payload, labelled as unsigned or keeping the old signature', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(row('auth'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit JWT payload' }));
    const editor = screen.getByRole('group', { name: 'JWT payload' });
    const payload = within(editor).getByLabelText<HTMLTextAreaElement>('Payload');
    expect(JSON.parse(payload.value)).toEqual({ sub: 'user-7', plan: 'pro' });

    fireEvent.change(payload, { target: { value: '{"sub": "user-7", "plan"' } });
    expect(within(editor).getByRole('button', { name: 'Apply to value' })).toHaveProperty(
      'disabled',
      true
    );
    fireEvent.change(payload, { target: { value: '{"sub":"user-7","plan":"enterprise"}' } });
    fireEvent.click(within(editor).getByLabelText(/Unsigned/));
    fireEvent.click(within(editor).getByRole('button', { name: 'Apply to value' }));
    expect(screen.getByText('Edited JWT: unsigned (alg: none). For testing.')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    const saved = fakeCookies.find('auth')[0]!.value;
    const [header, body, signature] = saved.split('.');
    const decode = (s: string) => JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
    expect(decode(header!)).toEqual({ alg: 'none', typ: 'JWT' });
    expect(decode(body!)).toEqual({ sub: 'user-7', plan: 'enterprise' });
    expect(signature).toBe('');
  });

  it('sets expiry from a preset', async () => {
    const { fakeCookies } = await renderPanel();
    fireEvent.click(row('auth'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const before = Date.now();
    fireEvent.click(screen.getByRole('button', { name: 'In 1 day' }));
    expect(screen.getByLabelText('Expiry date')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    const expires = fakeCookies.find('auth')[0]!.expirationDate! * 1000;
    expect(expires).toBeGreaterThan(before + 86_400_000 - 120_000);
    expect(expires).toBeLessThan(before + 86_400_000 + 60_000);
  });

  it('changes settings from the settings sheet', async () => {
    const { store } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings…' }));
    const sheet = screen.getByRole('region', { name: 'Settings' });

    fireEvent.click(
      within(within(sheet).getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', {
        name: 'Dark'
      })
    );
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    fireEvent.click(
      within(within(sheet).getByRole('radiogroup', { name: 'Density' })).getByRole('radio', {
        name: 'Compact'
      })
    );
    expect(document.querySelector('.p-root')?.getAttribute('data-density')).toBe('compact');

    const mask = within(sheet).getByRole('switch', { name: 'Mask values' });
    fireEvent.click(mask);
    expect(mask.getAttribute('aria-checked')).toBe('true');
    expect(store.getState().settings.mask).toBe(true);

    fireEvent.click(
      within(within(sheet).getByRole('radiogroup', { name: 'Sort sites' })).getByRole('radio', {
        name: 'Most cookies'
      })
    );
    expect(store.getState().settings.siteSort).toBe('count');
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Offer to reload the page' }));
    expect(store.getState().settings.reloadPrompt).toBe(false);

    // Back to system for later tests.
    fireEvent.click(
      within(within(sheet).getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', {
        name: 'System'
      })
    );
  });

  it('browses IndexedDB records and cached responses in the Data tab, read-only', async () => {
    const values = Array.from({ length: 60 }, (_, i) =>
      JSON.stringify({ id: i + 1, total: i * 10 })
    );
    const seen: Array<{ offset: number; query: string | undefined }> = [];
    const siteData: SiteDataService = {
      databases: async () => ({
        origin: 'https://app.example.com',
        databases: [
          {
            name: 'shop',
            version: 3,
            stores: [
              {
                name: 'orders',
                keyPath: 'id',
                autoIncrement: false,
                indexes: ['by_date'],
                count: 60
              }
            ]
          },
          { name: 'broken', version: 1, stores: [], error: 'Busy upgrading.' }
        ]
      }),
      records: async (_tab, _db, _store, offset, query) => {
        seen.push({ offset, query });
        const all = values
          .map((value, position) => ({ position, key: String(position + 1), value }))
          .slice(offset)
          .filter((r) => !query || r.key === query);
        const page = all.slice(0, 50);
        return {
          total: 60,
          records: page.map((r) => ({
            position: r.position,
            key: r.key,
            keyId: `s:${r.key}`,
            preview: r.value,
            size: r.value.length
          })),
          more: all.length > 50,
          next: (page.at(-1)?.position ?? 59) + 1,
          partial: false,
          scanned: 0
        };
      },
      record: async (_tab, _db, _store, record) => ({
        key: record.key,
        value: values[record.position]!,
        truncated: false,
        length: values[record.position]!.length
      }),
      caches: async () => ({
        origin: 'https://app.example.com',
        caches: [{ name: 'v1', count: 1 }]
      }),
      cacheEntries: async () => ({
        total: 1,
        matched: 1,
        entries: [{ url: 'https://app.example.com/api', method: 'GET', index: 0 }]
      }),
      cacheResponse: async () => ({
        status: 200,
        statusText: 'OK',
        type: 'basic',
        headers: [['content-type', 'application/json']],
        body: '{"ok":true}',
        bodyNote: '',
        bodySize: 11
      })
    };
    await renderPanel({ siteData });
    fireEvent.click(screen.getByRole('tab', { name: /Data/ }));

    // The overview: databases with their stores, then caches; a count on the tab.
    const idb = await screen.findByRole('region', { name: 'IndexedDB' });
    expect(within(idb).getByText('Busy upgrading.')).toBeTruthy();
    expect(within(screen.getByRole('tab', { name: /Data/ })).getByText('3')).toBeTruthy();
    expect(within(screen.getByRole('radio', { name: /Cache/ })).getByText('1')).toBeTruthy();

    // A store: the first 50 records, then the rest on Load more.
    fireEvent.click(within(idb).getByRole('button', { name: /orders/ }));
    expect(await screen.findByRole('button', { name: 'Record 50' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record 51' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Load more · 50 of 60 records/ }));
    expect(await screen.findByRole('button', { name: 'Record 60' })).toBeTruthy();
    expect(seen.at(-1)).toEqual({ offset: 50, query: '' });

    // Search runs in the page, inside the store.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: '7' }
    });
    await waitFor(() => expect(seen.at(-1)).toEqual({ offset: 0, query: '7' }));
    expect(await screen.findByText(/contains “7”/)).toBeTruthy();

    // A record opens in a sheet with its whole value, read on demand.
    fireEvent.click(await screen.findByRole('button', { name: 'Record 7' }));
    const record = screen.getByRole('region', { name: 'Record' });
    expect(within(record).getByText(/shop/)).toBeTruthy();
    expect(await within(record).findByText('total')).toBeTruthy();

    // Escape closes the record; leaving the store clears its search.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Record' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'IndexedDB' }));
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search' }).value).toBe('');

    // The switch beside the site shows caches instead; IndexedDB is first.
    expect(screen.getByRole('radio', { name: /IndexedDB/ }).getAttribute('aria-checked')).toBe(
      'true'
    );
    expect(screen.queryByRole('region', { name: 'Cache Storage' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Cache/ }));
    // Caches: a request opens to its status, headers and body.
    const caches = await screen.findByRole('region', { name: 'Cache Storage' });
    fireEvent.click(within(caches).getByRole('button', { name: /v1/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'GET https://app.example.com/api' }));
    const response = screen.getByRole('region', { name: 'Cached response' });
    expect(await within(response).findByText(/200/)).toBeTruthy();
    expect(within(response).getByText('application/json')).toBeTruthy();
    fireEvent.click(within(response).getByRole('button', { name: 'v1' }));
    expect(screen.queryByRole('region', { name: 'Cached response' })).toBeNull();

    // Nothing to add on a read-only tab: the footer reads again instead.
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Read again' })).toBeTruthy();
  });
});
