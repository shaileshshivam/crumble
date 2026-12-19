import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { expect, test } from './fixtures';

/** Row button for a cookie or storage key in the panel list. */
const row = (panel: import('@playwright/test').Page, name: string) =>
  panel.locator('.p-row-main', {
    has: panel.locator('.p-row-name', { hasText: new RegExp(`^${name}$`) })
  });

test.describe('as shipped (site access is optional)', () => {
  test.use({ variant: 'shipped' });

  test('installs without host access and asks per site', async ({ openPanel, worker, errors }) => {
    const granted = await worker.evaluate(() => chrome.permissions.getAll());
    expect(granted.origins ?? []).toEqual([]);

    const behavior = await worker.evaluate(() => chrome.sidePanel.getPanelBehavior());
    expect(behavior.openPanelOnActionClick).toBe(true);

    const panel = await openPanel();
    await expect(panel.getByText('Allow Crumble to read app.crumble.test?')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Allow on this site' })).toBeVisible();
    // Without access Chrome returns none of the site's cookies.
    await expect(panel.locator('.p-row')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('with site access', () => {
  test('lists real cookies with decoded types', async ({ openPanel, errors }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    await expect(row(panel, 'prefs')).toBeVisible();
    await expect(row(panel, 'plain')).toBeVisible();
    await expect(row(panel, 'session').getByText('JWT')).toBeVisible();
    await expect(row(panel, 'prefs').getByText('JSON')).toBeVisible();
    await expect(panel.getByText('Allow Crumble to read')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('decodes a JWT cookie', async ({ openPanel }) => {
    const panel = await openPanel();
    await row(panel, 'session').click();
    await expect(panel.getByRole('tree', { name: 'session JWT payload' })).toBeVisible();
    await expect(panel.getByText('"user-42"')).toBeVisible();
    await expect(panel.getByText(/Expires in/).first()).toBeVisible();
    await expect(panel.locator('.p-prop-k', { hasText: 'HttpOnly' })).toBeVisible();
  });

  test('edits a cookie in the browser jar, keeping it host-only', async ({
    openPanel,
    context,
    siteUrl
  }) => {
    const panel = await openPanel();
    await row(panel, 'plain').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Value' }).fill('changed');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByText('Saved “plain”.')).toBeVisible();

    const plain = (await context.cookies(siteUrl)).filter((cookie) => cookie.name === 'plain');
    expect(plain).toHaveLength(1);
    expect(plain[0]).toMatchObject({ value: 'changed', domain: 'app.crumble.test' });
  });

  test('renames a domain cookie without leaving a duplicate', async ({
    openPanel,
    context,
    siteUrl
  }) => {
    const panel = await openPanel();
    await row(panel, 'prefs').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Name' }).fill('settings');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(row(panel, 'settings')).toBeVisible();

    const names = (await context.cookies(siteUrl))
      .map((cookie) => `${cookie.name}@${cookie.domain}`)
      .sort();
    expect(names).toEqual([
      'plain@app.crumble.test',
      'session@app.crumble.test',
      'settings@.crumble.test'
    ]);
  });

  test('deletes and undoes', async ({ openPanel, context, siteUrl }) => {
    const panel = await openPanel();
    await row(panel, 'session').click();
    await panel.getByRole('button', { name: 'Delete session' }).click();
    await expect(panel.getByText('Deleted “session”.')).toBeVisible();
    expect((await context.cookies(siteUrl)).some((cookie) => cookie.name === 'session')).toBe(
      false
    );

    await panel.getByRole('button', { name: /Undo/ }).click();
    await expect(row(panel, 'session')).toBeVisible();
    const restored = (await context.cookies(siteUrl)).find((cookie) => cookie.name === 'session');
    expect(restored).toMatchObject({ httpOnly: true, domain: 'app.crumble.test', sameSite: 'Lax' });
  });

  test('updates live when the page sets a cookie', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await expect(row(panel, 'plain')).toBeVisible();
    await site.evaluate(() => {
      document.cookie = 'fromPage=1; path=/';
    });
    await expect(row(panel, 'fromPage')).toBeVisible();
  });

  test('reads and edits the page’s localStorage', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    await expect(row(panel, 'cart')).toBeVisible();
    await expect(row(panel, 'cart').getByText('JSON')).toBeVisible();

    await row(panel, 'flag').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Value' }).fill('off');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByText('Saved “flag”.')).toBeVisible();
    expect(await site.evaluate(() => localStorage.getItem('flag'))).toBe('off');

    await panel.keyboard.press('Escape');
    await expect(panel.getByRole('region', { name: 'Details' })).toHaveCount(0);
    await panel.getByRole('tab', { name: /Session/ }).click();
    await expect(row(panel, 'visit')).toBeVisible();
  });

  test('keeps pins and settings across reopening', async ({ openPanel }) => {
    let panel = await openPanel();
    await row(panel, 'plain').click();
    await panel.getByRole('button', { name: 'Pin to top' }).click();
    await panel.getByRole('button', { name: 'Cookies', exact: true }).click();
    await panel.getByRole('button', { name: 'Mask values' }).click();
    await panel.close();

    panel = await openPanel();
    await expect(panel.locator('.p-row-name').first()).toHaveText('plain');
    await expect(panel.getByRole('button', { name: 'Show values' })).toBeVisible();
  });

  test('runs without errors in the panel or service worker', async ({
    openPanel,
    worker,
    errors
  }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    await panel.keyboard.press('ControlOrMeta+k');
    await panel.getByRole('combobox', { name: 'Command' }).fill('session');
    await panel.keyboard.press('Escape');
    await panel.getByRole('tab', { name: /Local/ }).click();
    await panel.getByRole('tab', { name: /Cookies/ }).click();
    expect(await worker.evaluate(() => typeof chrome.sidePanel.setPanelBehavior)).toBe('function');
    expect(errors).toEqual([]);
  });

  test('groups All sites by site and deletes one site', async ({ openPanel, context, siteUrl }) => {
    const other = siteUrl.replace('app.crumble.test', 'shop.othersite.test');
    const otherPage = await context.newPage();
    await otherPage.goto(other);
    expect((await context.cookies(other)).length).toBeGreaterThan(0);

    const panel = await openPanel();
    await panel.getByRole('button', { name: 'All sites' }).click();
    const groups = panel.getByRole('list', { name: 'Cookies by site' });
    await expect(groups.locator('.p-group-site')).toHaveText(['crumble.test', 'othersite.test']);
    await expect(groups.locator('.p-group').first().getByText('This tab')).toBeVisible();

    await panel.getByRole('button', { name: 'Actions for othersite.test' }).click();
    await panel.getByRole('menuitem', { name: /^Delete \d+ cookies?…$/ }).click();
    await panel
      .getByRole('dialog')
      .getByRole('button', { name: /^Delete \d+$/ })
      .click();
    await expect(groups.locator('.p-group-site')).toHaveText(['crumble.test']);
    expect(await context.cookies(other)).toEqual([]);
    expect((await context.cookies(siteUrl)).length).toBe(3);
  });

  test('reloads the inspected page after a change', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await row(panel, 'plain').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Value' }).fill('reloaded');
    await panel.getByRole('button', { name: 'Save' }).click();
    const request = site.waitForRequest((r) => r.isNavigationRequest());
    await panel.getByRole('button', { name: 'Reload page' }).click();
    // The reload sent the edited cookie to the server.
    expect(await (await request).headerValue('cookie')).toContain('plain=reloaded');
  });

  test('logs what the site and Crumble change in Activity', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await expect(row(panel, 'plain')).toBeVisible();
    await site.evaluate(() => {
      document.cookie = 'cart=3; path=/';
    });
    await expect(row(panel, 'cart')).toBeVisible();
    await row(panel, 'plain').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Value' }).fill('bye');
    await panel.getByRole('button', { name: 'Save' }).click();
    await panel.keyboard.press('Escape');

    await panel.getByRole('button', { name: /^Activity/ }).click();
    const list = panel.getByRole('list', { name: 'Cookie changes' });
    const items = list.getByRole('listitem');
    await expect(items.nth(0)).toContainText('Changed');
    await expect(items.nth(0)).toContainText('plain');
    await expect(items.nth(0)).toContainText('by Crumble');
    await expect(items.nth(1)).toContainText('Added');
    await expect(items.nth(1)).toContainText('cart');
    await expect(items.nth(1)).not.toContainText('by Crumble');
  });

  test('records what the page changes and restores the start', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await expect(row(panel, 'plain')).toBeVisible();
    await panel.getByRole('button', { name: 'More actions' }).click();
    await panel.getByRole('menuitem', { name: 'Record changes' }).click();
    await expect(panel.getByText(/Recording from/)).toBeVisible();

    // What a sign-in might do.
    await site.evaluate(() => {
      document.cookie = 'auth_token=abc123; path=/';
      document.cookie = 'plain=; path=/; max-age=0';
      localStorage.setItem('user', '{"id":7}');
    });
    await expect(row(panel, 'auth_token')).toBeVisible();
    await panel.getByRole('button', { name: 'Stop' }).click();

    const sheet = panel.getByRole('region', { name: 'Recording' });
    const cookies = sheet.getByRole('list', { name: 'Cookies changes' });
    await expect(cookies.getByRole('listitem').filter({ hasText: 'auth_token' })).toContainText(
      'Added'
    );
    await expect(cookies.getByRole('listitem').filter({ hasText: 'plain' })).toContainText(
      'Removed'
    );
    await expect(sheet.getByRole('list', { name: 'localStorage changes' })).toContainText('user');

    await sheet.getByRole('button', { name: 'Restore start…' }).click();
    await sheet.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(panel.getByRole('status').filter({ hasText: 'Restored' })).toBeVisible();
    const state = await site.evaluate(() => ({
      cookie: document.cookie,
      user: localStorage.getItem('user')
    }));
    expect(state.cookie).toContain('plain=hello');
    expect(state.cookie).not.toContain('auth_token=');
    expect(state.user).toBeNull();
  });

  test('agrees with Chrome on which cookies a request carries', async ({
    openPanel,
    context,
    siteUrl
  }) => {
    const port = new URL(siteUrl).port;
    // Cookies that the path, host-only and Secure rules each exclude somewhere.
    await context.addCookies([
      { name: 'admin', value: '1', domain: 'app.crumble.test', path: '/admin' },
      { name: 'shop', value: '1', domain: 'shop.crumble.test', path: '/' },
      { name: 'sec', value: '1', domain: '.crumble.test', path: '/', secure: true }
    ]);
    const panel = await openPanel();
    await expect(row(panel, 'admin')).toBeVisible();
    await panel.getByRole('button', { name: 'More actions' }).click();
    await panel.getByRole('menuitem', { name: 'Will it be sent?…' }).click();
    const sheet = panel.getByRole('region', { name: 'Will it be sent?' });
    const input = sheet.getByRole('textbox', { name: 'Request URL' });

    for (const path of [
      'http://app.crumble.test',
      'http://app.crumble.test',
      'http://shop.crumble.test'
    ].map((origin, i) => `${origin}:${port}${['/', '/admin/users', '/'][i]}`)) {
      await input.fill(path);
      const chrome = await panel.evaluate(
        async (url) => (await chrome.cookies.getAll({ url })).map((c) => c.name).sort(),
        path
      );
      const ours = (
        await sheet
          .getByRole('region', { name: 'Sent', exact: true })
          .locator('.p-tl-name')
          .allTextContents()
      ).sort();
      expect(ours, path).toEqual(chrome);
    }

    // Every exclusion names its rule.
    await input.fill(`http://app.crumble.test:${port}/`);
    const notSent = sheet.getByRole('region', { name: 'Not sent' });
    await expect(notSent).toContainText('Path /admin doesn’t match /');
    await expect(notSent).toContainText('Domain shop.crumble.test doesn’t cover app.crumble.test');
    await expect(notSent).toContainText('Secure, but the URL is not HTTPS');
  });

  test('sizes the Cookie header exactly as Chrome sends it', async ({
    openPanel,
    site,
    context
  }) => {
    await context.addCookies([
      {
        name: 'unicode',
        value: encodeURIComponent('🍪 crumbs'),
        domain: 'app.crumble.test',
        path: '/'
      }
    ]);
    const panel = await openPanel();
    await expect(row(panel, 'unicode')).toBeVisible();
    const request = site.waitForRequest((r) => r.isNavigationRequest());
    await site.reload();
    const sent = (await (await request).headerValue('cookie')) ?? '';

    await panel.getByRole('button', { name: 'More actions' }).click();
    await panel.getByRole('menuitem', { name: 'Size and limits…' }).click();
    const note = panel.getByRole('region', { name: 'This page' }).locator('.p-size-note');
    const shown = Number(
      (await note.textContent())?.match(/([\d,]+) of 8,192 bytes/)?.[1]?.replace(/,/g, '')
    );
    expect(shown).toBe(Buffer.byteLength(sent));
    await expect(note).toContainText(`${sent.split('; ').length} cookies`);
  });

  test('exports state that Playwright and curl can use', async ({ openPanel, site, siteUrl }) => {
    await site.evaluate(() => localStorage.setItem('signed_in_user', '42'));
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    // Keep what the panel copies (reading the clipboard back needs a permission
    // Chrome doesn't grant to extension pages in tests).
    await panel.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: async (text: string) => {
          (window as unknown as { copied: string }).copied = text;
        }
      });
    });
    const exportAs = async (format: RegExp) => {
      await panel.getByRole('button', { name: 'More actions' }).click();
      await panel.getByRole('menuitem', { name: /^Export \d+ cookies…$/ }).click();
      await panel.getByRole('radio', { name: format }).click();
      await panel.getByRole('button', { name: 'Copy', exact: true }).click();
      await expect(panel.getByRole('status').filter({ hasText: 'Copied' })).toBeVisible();
      return panel.evaluate(() => (window as unknown as { copied: string }).copied);
    };

    // What Chrome itself sends to the site.
    const request = site.waitForRequest((r) => r.isNavigationRequest());
    await site.reload();
    const chromeSends = ((await (await request).headerValue('cookie')) ?? '').split('; ').sort();

    // 1. A fresh Playwright browser loaded with the exported storageState is signed in.
    const state = JSON.parse(await exportAs(/Playwright/));
    const browser = await chromium.launch({
      args: ['--host-resolver-rules=MAP *.crumble.test 127.0.0.1, MAP crumble.test 127.0.0.1']
    });
    try {
      const fresh = await browser.newContext({ storageState: state });
      const page = await fresh.newPage();
      const sent = page.waitForRequest((r) => r.isNavigationRequest());
      await page.goto(`${siteUrl}account`);
      expect(((await (await sent).headerValue('cookie')) ?? '').split('; ').sort()).toEqual(
        chromeSends
      );
      expect(await page.evaluate(() => localStorage.getItem('signed_in_user'))).toBe('42');
    } finally {
      await browser.close();
    }

    // 2. curl -b cookies.txt sends the same cookies.
    const dir = mkdtempSync(join(tmpdir(), 'crumble-'));
    const file = join(dir, 'cookies.txt');
    writeFileSync(file, await exportAs(/cookies\.txt/));
    const url = new URL(siteUrl);
    // Async: the test site's server runs in this same process.
    const curl = await new Promise<{ stderr: string }>((resolve, reject) => {
      execFile(
        'curl',
        [
          '-sv',
          '-o',
          '/dev/null',
          '--max-time',
          '10',
          '--resolve',
          `${url.hostname}:${url.port}:127.0.0.1`,
          '-b',
          file,
          siteUrl
        ],
        { encoding: 'utf8' },
        (error, _stdout, stderr) => (error ? reject(error) : resolve({ stderr }))
      );
    });
    const header = curl.stderr.match(/^> Cookie: (.*)$/m)?.[1]?.trim() ?? '';
    expect(header.split('; ').sort()).toEqual(chromeSends);
    rmSync(dir, { recursive: true, force: true });
  });

  test('flips a pinned on/off value from the toggle strip', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    await row(panel, 'flag').click();
    await panel.getByRole('button', { name: 'Pin to top' }).click();
    await panel
      .getByRole('button', { name: 'Local storage' })
      .or(panel.locator('.p-back'))
      .first()
      .click();

    const toggle = panel
      .getByRole('region', { name: 'Toggles' })
      .getByRole('switch', { name: 'flag' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(await site.evaluate(() => localStorage.getItem('flag'))).toBe('off');

    // Undo from the toast puts it back in the page.
    await panel.getByRole('button', { name: /Undo/ }).click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(await site.evaluate(() => localStorage.getItem('flag'))).toBe('on');
  });

  test('puts a locked cookie back when the page overwrites it, without looping', async ({
    openPanel,
    site
  }) => {
    const panel = await openPanel();
    await row(panel, 'plain').click();
    await panel.getByRole('button', { name: 'Lock value' }).click();
    await panel.locator('.p-back').click();
    await expect(row(panel, 'plain').getByText('Locked')).toBeVisible();

    await site.evaluate(() => {
      document.cookie = 'plain=overwritten; path=/';
    });
    await expect.poll(() => site.evaluate(() => document.cookie)).toContain('plain=hello');

    // Settles: exactly the page's change and one restore, nothing after.
    await site.waitForTimeout(1000);
    expect(await site.evaluate(() => document.cookie)).toContain('plain=hello');
    await panel.getByRole('button', { name: /^Activity/ }).click();
    const items = panel
      .getByRole('list', { name: 'Cookie changes' })
      .getByRole('listitem')
      .filter({ hasText: 'plain' });
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('restored by lock');
    await expect(items.nth(1)).not.toContainText('by Crumble');
  });

  test('fresh visit and log out clear the right things, with one undo', async ({
    openPanel,
    site
  }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    const open = async (name: RegExp) => {
      await panel.getByRole('button', { name: 'More actions' }).click();
      await panel.getByRole('menuitem', { name }).click();
      return panel.getByRole('dialog');
    };

    // Log out: session cookies (session, plain) go; prefs has Max-Age and stays.
    let dialog = await open(/Log out of/);
    const cookies = dialog.getByRole('region', { name: 'Cookies' });
    await expect(cookies).toContainText('session');
    await expect(cookies).toContainText('plain');
    await expect(cookies).not.toContainText('prefs');
    await dialog.getByRole('button', { name: 'Clear 2' }).click();
    await expect(row(panel, 'session')).toHaveCount(0);
    await expect(row(panel, 'prefs')).toBeVisible();
    await panel.getByRole('button', { name: /Undo/ }).click();
    await expect(row(panel, 'session')).toBeVisible();

    // Fresh visit: every cookie of the site plus the page's storage.
    dialog = await open(/Fresh visit on/);
    await expect(dialog.getByRole('region', { name: 'localStorage' })).toContainText('cart');
    await expect(dialog.getByRole('region', { name: 'sessionStorage' })).toContainText('visit');
    await dialog.getByRole('button', { name: /^Clear \d+$/ }).click();
    await expect(panel.getByRole('status').filter({ hasText: 'Fresh visit' })).toBeVisible();
    expect(
      await site.evaluate(() => ({
        cookie: document.cookie,
        local: localStorage.length,
        session: sessionStorage.length
      }))
    ).toEqual({ cookie: '', local: 0, session: 0 });
    const request = site.waitForRequest((r) => r.url().endsWith('/ping'));
    await site.evaluate(() => fetch('/ping'));
    expect(await (await request).headerValue('cookie')).toBeNull();

    await panel.getByRole('button', { name: /Undo/ }).click();
    await expect(row(panel, 'session')).toBeVisible();
    expect(await site.evaluate(() => localStorage.getItem('flag'))).toBe('on');
  });

  test('power search filters by attributes and explains bad queries', async ({ openPanel }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    const search = panel.getByRole('searchbox', { name: 'Search' });

    await search.fill('is:httponly');
    await expect(row(panel, 'session')).toBeVisible();
    await expect(row(panel, 'plain')).toHaveCount(0);

    await search.fill('session:no');
    await expect(row(panel, 'prefs')).toBeVisible();
    await expect(row(panel, 'session')).toHaveCount(0);

    await search.fill('expires:soon');
    await expect(panel.getByText(/“expires:soon” isn’t a time/)).toBeVisible();
    await expect(row(panel, 'session')).toBeVisible();

    await search.fill('-name:session -name:prefs');
    await expect(row(panel, 'plain')).toBeVisible();
    await expect(row(panel, 'session')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Remove not name:prefs' }).click();
    await expect(search).toHaveValue('-name:session');
  });

  test('edits a JWT payload and sets a preset expiry; the site receives it', async ({
    openPanel,
    context,
    site,
    siteUrl
  }) => {
    const panel = await openPanel();
    await row(panel, 'session').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('button', { name: 'Edit JWT payload' }).click();
    const editor = panel.getByRole('group', { name: 'JWT payload' });
    const payload = editor.getByRole('textbox', { name: 'Payload' });
    const claims = JSON.parse(await payload.inputValue()) as Record<string, unknown>;
    await payload.fill(JSON.stringify({ ...claims, role: 'admin' }));
    await editor.getByRole('button', { name: 'Apply to value' }).click();
    await expect(
      panel.getByText(/keeps the original signature, which no longer matches/)
    ).toBeVisible();
    await panel.getByRole('button', { name: 'In 1 hour' }).click();
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByText('Saved “session”.')).toBeVisible();

    const [cookie] = (await context.cookies(siteUrl)).filter((c) => c.name === 'session');
    const hours = (cookie!.expires * 1000 - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(0.9);
    expect(hours).toBeLessThan(1.05);
    expect(cookie!.httpOnly).toBe(true);

    const request = site.waitForRequest((r) => r.url().endsWith('/ping'));
    await site.evaluate(() => fetch('/ping'));
    const header = (await (await request).headerValue('cookie')) ?? '';
    const token = /session=([^;]+)/.exec(header)![1]!;
    const body = JSON.parse(
      Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')
    ) as Record<string, unknown>;
    expect(body).toMatchObject({ ...claims, role: 'admin' });
  });

  test('settings persist across panels and change behaviour', async ({ openPanel }) => {
    let panel = await openPanel();
    await panel.getByRole('button', { name: 'More actions' }).click();
    await panel.getByRole('menuitem', { name: 'Settings…' }).click();
    const sheet = panel.getByRole('region', { name: 'Settings' });
    await sheet
      .getByRole('radiogroup', { name: 'Density' })
      .getByRole('radio', { name: 'Compact' })
      .click();
    await sheet.getByRole('switch', { name: 'Offer to reload the page' }).click();
    await panel.close();

    panel = await openPanel();
    await expect(panel.locator('.p-root')).toHaveAttribute('data-density', 'compact');
    await row(panel, 'plain').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Value' }).fill('again');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByText('Saved “plain”.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Reload page' })).toHaveCount(0);
  });

  test('storage lists update when the page changes them, also after navigating', async ({
    openPanel,
    site,
    siteUrl
  }) => {
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    await expect(row(panel, 'cart')).toBeVisible();

    await site.evaluate(() => {
      localStorage.setItem('added_by_page', 'yes');
      localStorage.removeItem('flag');
    });
    await expect(row(panel, 'added_by_page')).toBeVisible({ timeout: 4000 });
    await expect(row(panel, 'flag')).toHaveCount(0);
    // The changed row is highlighted briefly.
    await expect(
      panel.locator('.p-row', { has: row(panel, 'added_by_page') }).locator('.p-row-flash')
    ).toHaveCount(1);

    // A new page in the same tab gets a new watcher.
    await site.goto(`${siteUrl}?second`);
    await site.evaluate(() => localStorage.setItem('after_navigation', '1'));
    await expect(row(panel, 'after_navigation')).toBeVisible({ timeout: 5000 });

    await panel.getByRole('tab', { name: /Session/ }).click();
    await expect(row(panel, 'visit')).toBeVisible();
    await site.evaluate(() => sessionStorage.setItem('step', '2'));
    await expect(row(panel, 'step')).toBeVisible({ timeout: 4000 });
  });

  test('reads IndexedDB and Cache Storage, paged, without changing them', async ({
    openPanel,
    site,
    siteUrl
  }) => {
    await site.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('shop', 2);
          open.onupgradeneeded = () => {
            const store = open.result.createObjectStore('orders', { keyPath: 'id' });
            store.createIndex('by_date', 'date');
          };
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('orders', 'readwrite');
            for (let id = 1; id <= 60; id += 1) {
              tx.objectStore('orders').put({
                id,
                total: id * 10,
                date: new Date(Date.UTC(2026, 0, id)),
                note: id === 1 ? new Blob(['x'], { type: 'text/plain' }) : null
              });
            }
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        })
    );
    let panel = await openPanel();
    const openData = async () => {
      await panel.getByRole('tab', { name: /Data/ }).click();
      return panel.getByRole('region', { name: 'IndexedDB' });
    };
    const idb = await openData();
    await expect(idb).toContainText('shop');
    await expect(idb).toContainText('v2');
    await expect(idb).toContainText('key id · 1 index');
    await idb.getByRole('button', { name: /orders, 60 records/ }).click();

    // 50 records, then the rest on Load more.
    const records = panel.getByRole('list', { name: 'Records' });
    await expect(records.getByRole('button', { name: 'Record 50' })).toBeVisible();
    await expect(records.getByRole('button', { name: 'Record 51' })).toHaveCount(0);
    await panel.getByRole('button', { name: /Load more · 50 of 60 records/ }).click();
    await expect(records.getByRole('button', { name: 'Record 60' })).toBeVisible();

    // Search runs inside the store, over keys and values.
    await panel.getByRole('searchbox', { name: 'Search' }).fill('"total":420');
    await expect(records.getByRole('button')).toHaveCount(1);
    await records.getByRole('button', { name: 'Record 42', exact: true }).click();
    const record = panel.getByRole('region', { name: 'Record' });
    await expect(record).toContainText('2026-02-11T00:00:00.000Z');
    await record.locator('.p-back').click();

    // The first record: dates and blobs described, not lost.
    await panel.getByRole('searchbox', { name: 'Search' }).fill('');
    await records.getByRole('button', { name: 'Record 1', exact: true }).click();
    await expect(record).toContainText('2026-01-01T00:00:00.000Z');
    await expect(record).toContainText('[Blob text/plain, 1 bytes]');
    await record.locator('.p-back').click();

    // Plain http has no Cache Storage; that's said, not hidden.
    await panel.getByRole('button', { name: 'IndexedDB', exact: true }).click();
    await panel.getByRole('radio', { name: /Cache/ }).click();
    await expect(panel.getByRole('region', { name: 'Cache Storage' })).toContainText(
      /needs a secure page/
    );
    // Reading didn't create or change any database.
    expect(
      await site.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
    ).toEqual(['shop']);
    await panel.close();

    // localhost is a secure context.
    await site.goto(siteUrl.replace('app.crumble.test', 'localhost'));
    await site.evaluate(async () => {
      const cache = await caches.open('v1');
      await cache.put(
        '/api/data',
        new Response(JSON.stringify({ ok: true, items: [1, 2] }), {
          headers: { 'content-type': 'application/json' }
        })
      );
      await cache.put(
        '/logo.png',
        new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
      );
    });
    panel = await openPanel();
    await openData();
    await panel.getByRole('radio', { name: /Cache/ }).click();
    await panel
      .getByRole('region', { name: 'Cache Storage' })
      .getByRole('button', { name: /v1, 2 requests/ })
      .click();
    await panel.getByRole('button', { name: /GET .*\/api\/data$/ }).click();
    const response = panel.getByRole('region', { name: 'Cached response' });
    await expect(response).toContainText('200');
    await expect(response).toContainText('application/json');
    await expect(response).toContainText('items');
    await response.locator('.p-back').click();
    await panel.getByRole('button', { name: /GET .*\/logo\.png$/ }).click();
    await expect(response.getByText('Not shown (image/png).')).toBeVisible();
  });
});
