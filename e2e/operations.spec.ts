// Every operation the panel offers, against a real browser and site, plus
// edge-case values and a large-profile performance run.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const row = (panel: Page, name: string) =>
  panel.locator('.p-row-main', {
    has: panel.locator('.p-row-name', { hasText: new RegExp(`^${name}$`) })
  });

/** Scrolls the list until a row has loaded (long lists render in batches). */
async function scrollTo(panel: Page, name: string) {
  for (let i = 0; i < 40 && !(await row(panel, name).count()); i += 1) {
    await panel.locator('.p-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await panel.waitForTimeout(50);
  }
  await row(panel, name).scrollIntoViewIfNeeded();
  await expect(row(panel, name)).toBeVisible();
}

/** The submit button of the open editor form. */
const submit = (panel: Page, label: string) =>
  panel.locator('form').getByRole('button', { name: label, exact: true }).click();

const menu = async (panel: Page, item: string | RegExp) => {
  await panel.getByRole('button', { name: 'More actions' }).click();
  await panel.getByRole('menuitem', { name: item }).click();
};

/** Keep what the panel copies; extension pages can't read the clipboard in tests. */
const captureClipboard = (panel: Page) =>
  panel.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => {
        (window as unknown as { copied: string }).copied = text;
      }
    });
  });
const copied = (panel: Page) =>
  panel.evaluate(() => (window as unknown as { copied?: string }).copied ?? '');

test.describe('operations', () => {
  test('adds a cookie with attributes; unusual values round-trip', async ({
    openPanel,
    context,
    site,
    siteUrl
  }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    await panel.getByRole('button', { name: 'Add cookie' }).click();
    // An invalid name is explained and blocks saving.
    await panel.getByRole('textbox', { name: 'Name' }).fill('bad name');
    await submit(panel, 'Add cookie');
    await expect(
      panel.getByRole('alert').filter({ hasText: 'Names can’t contain spaces' })
    ).toBeVisible();

    await panel.getByRole('textbox', { name: 'Name' }).fill('unicode_pref');
    await panel.getByRole('textbox', { name: 'Value' }).fill('héllo ✓ "quoted" =x');
    await panel.getByRole('radio', { name: 'Strict' }).click();
    await panel.getByRole('button', { name: 'In 1 day' }).click();
    await submit(panel, 'Add cookie');
    // The new cookie opens; back to the list.
    await expect(panel.getByRole('heading', { name: 'unicode_pref' })).toBeVisible();
    await panel.locator('.p-back').click();
    await expect(row(panel, 'unicode_pref')).toBeVisible();

    const [cookie] = (await context.cookies(siteUrl)).filter((c) => c.name === 'unicode_pref');
    expect(cookie).toMatchObject({ value: 'héllo ✓ "quoted" =x', sameSite: 'Strict', path: '/' });
    expect((cookie!.expires * 1000 - Date.now()) / 86_400_000).toBeGreaterThan(0.95);
    // The page receives exactly that value.
    expect(await site.evaluate(() => document.cookie)).toContain(
      'unicode_pref=héllo ✓ "quoted" =x'
    );

    // An empty value is allowed and kept.
    await panel.getByRole('button', { name: 'Add cookie' }).click();
    await panel.getByRole('textbox', { name: 'Name' }).fill('empty_one');
    await submit(panel, 'Add cookie');
    await expect(panel.getByRole('heading', { name: 'empty_one' })).toBeVisible();
    expect((await context.cookies(siteUrl)).find((c) => c.name === 'empty_one')?.value).toBe('');
  });

  test('a cookie over the 4 KB limit is refused with a reason, not silently', async ({
    openPanel,
    context,
    siteUrl
  }) => {
    const panel = await openPanel();
    await panel.getByRole('button', { name: 'Add cookie' }).click();
    await panel.getByRole('textbox', { name: 'Name' }).fill('too_big');
    await panel.getByRole('textbox', { name: 'Value' }).fill('x'.repeat(4100));
    await submit(panel, 'Add cookie');
    await expect(
      panel.getByRole('alert').filter({ hasText: 'Name and value are 4,107 bytes' })
    ).toBeVisible();
    expect((await context.cookies(siteUrl)).some((c) => c.name === 'too_big')).toBe(false);
  });

  test('copies a cookie in each format', async ({ openPanel }) => {
    const panel = await openPanel();
    await captureClipboard(panel);
    await row(panel, 'prefs').click();
    await panel
      .getByRole('button', { name: /Copy JSON/ })
      .first()
      .click();
    expect(JSON.parse(await copied(panel))).toEqual({ theme: 'dark', dense: true });
    await panel.keyboard.press('Escape');
    // Row shortcut: C copies the focused row's raw value.
    await row(panel, 'plain').focus();
    await panel.keyboard.press('c');
    await expect.poll(() => copied(panel)).toBe('hello');
  });

  test('web storage: add, delete with undo, pin that persists', async ({ openPanel, site }) => {
    let panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    await expect(row(panel, 'cart')).toBeVisible();

    await panel.getByRole('button', { name: 'Add key' }).click();
    await panel.getByRole('textbox', { name: 'Key' }).fill('feature.x');
    await panel.getByRole('textbox', { name: 'Value' }).fill('{"on":true}');
    await submit(panel, 'Add key');
    await expect(panel.getByRole('heading', { name: 'feature.x' })).toBeVisible();
    await panel.locator('.p-back').click();
    await expect(row(panel, 'feature.x')).toBeVisible();
    expect(await site.evaluate(() => localStorage.getItem('feature.x'))).toBe('{"on":true}');

    await row(panel, 'cart').click();
    await panel.getByRole('button', { name: 'Delete cart' }).click();
    await expect(row(panel, 'cart')).toHaveCount(0);
    expect(await site.evaluate(() => localStorage.getItem('cart'))).toBeNull();
    await panel.getByRole('button', { name: /Undo/ }).click();
    await expect(row(panel, 'cart')).toBeVisible();
    expect(await site.evaluate(() => localStorage.getItem('cart'))).toContain('A1');

    await row(panel, 'flag').click();
    await panel.getByRole('button', { name: 'Pin to top' }).click();
    await panel.locator('.p-back').click();
    await panel.close();
    panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    // Pinned keys lead the list.
    await expect(panel.locator('.p-row-name').first()).toHaveText('flag');
  });

  test('storage exports and imports through JSON', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await captureClipboard(panel);
    await panel.getByRole('tab', { name: /Local/ }).click();
    await expect(row(panel, 'cart')).toBeVisible();
    await menu(panel, /^Copy \d+ keys as JSON$/);
    const exported = await copied(panel);
    expect(exported).toContain('cart');

    await site.evaluate(() => localStorage.clear());
    await expect(row(panel, 'cart')).toHaveCount(0, { timeout: 4000 });
    await menu(panel, 'Import…');
    await panel.getByRole('textbox', { name: 'Text to import' }).fill(exported);
    await panel
      .getByRole('dialog')
      .getByRole('button', { name: /^Import/ })
      .click();
    await expect(row(panel, 'cart')).toBeVisible();
    expect(await site.evaluate(() => localStorage.getItem('flag'))).toBe('on');
  });

  test('profiles save, restore after a fresh visit, and delete', async ({ openPanel, site }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    await menu(panel, 'Profiles…');
    await panel.getByRole('textbox', { name: 'Profile name' }).fill('Signed in');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.locator('.p-profile-name')).toHaveText(['Signed in']);
    await panel.keyboard.press('Escape');

    await menu(panel, /Fresh visit on/);
    await panel
      .getByRole('dialog')
      .getByRole('button', { name: /^Clear \d+$/ })
      .click();
    await expect(row(panel, 'session')).toHaveCount(0);

    await menu(panel, 'Profiles…');
    await panel.getByRole('button', { name: 'Apply' }).click();
    await expect(row(panel, 'session')).toBeVisible();
    expect(await site.evaluate(() => localStorage.getItem('flag'))).toBe('on');
    const request = site.waitForRequest((r) => r.url().endsWith('/ping'));
    await site.evaluate(() => fetch('/ping'));
    expect(await (await request).headerValue('cookie')).toContain('session=');

    await menu(panel, 'Profiles…');
    await panel.getByRole('button', { name: 'Delete' }).click();
    await panel.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(panel.getByText('No profiles yet.')).toBeVisible();
  });

  test('keyboard: palette, scopes, search, new, undo', async ({ openPanel, context, siteUrl }) => {
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    await panel.locator('body').click();
    await panel.keyboard.press('2');
    await expect(row(panel, 'cart')).toBeVisible();
    await panel.keyboard.press('1');
    await expect(row(panel, 'session')).toBeVisible();

    await panel.keyboard.press('/');
    await expect(panel.getByRole('searchbox', { name: 'Search' })).toBeFocused();
    await panel.keyboard.type('plain');
    await expect(row(panel, 'session')).toHaveCount(0);
    await panel.keyboard.press('Escape');
    await expect(row(panel, 'session')).toBeVisible();

    await panel.keyboard.press('ControlOrMeta+k');
    const palette = panel.getByRole('dialog');
    await palette.getByRole('combobox').fill('delete shown');
    await panel.keyboard.press('Enter');
    await panel
      .getByRole('dialog')
      .getByRole('button', { name: /^Delete \d+$/ })
      .click();
    await expect(row(panel, 'session')).toHaveCount(0);
    expect(await context.cookies(siteUrl)).toEqual([]);
    // Not from a text field: there ⌘Z is the field's own undo.
    await panel.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await panel.keyboard.press('ControlOrMeta+z');
    await expect(row(panel, 'session')).toBeVisible();
    expect((await context.cookies(siteUrl)).length).toBeGreaterThanOrEqual(3);

    await panel.keyboard.press('n');
    await expect(panel.getByRole('textbox', { name: 'Name' })).toBeFocused();
  });

  test('partitioned (CHIPS) cookies are listed, marked and editable', async ({
    openPanel,
    context,
    site,
    siteUrl
  }) => {
    // Secure cookies work on localhost over http.
    const local = siteUrl.replace('app.crumble.test', 'localhost');
    await site.goto(local);
    await site.evaluate(() => {
      document.cookie = 'chip=embedded; Secure; SameSite=None; Partitioned; Path=/';
    });
    const panel = await openPanel();
    await expect(row(panel, 'chip')).toBeVisible();
    await expect(row(panel, 'chip').getByText('Partitioned')).toBeVisible();
    await panel.getByRole('button', { name: /Partitioned/ }).click();
    await expect(panel.locator('.p-row-name')).toHaveText(['chip']);

    await row(panel, 'chip').click();
    await panel.getByRole('button', { name: 'Edit' }).click();
    await panel.getByRole('textbox', { name: 'Value' }).fill('edited');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByText('Saved “chip”.')).toBeVisible();
    // Still one partitioned cookie, now with the new value, as the page sees it.
    expect(await site.evaluate(() => document.cookie)).toContain('chip=edited');
    const chips = (await context.cookies(local)).filter((c) => c.name === 'chip');
    expect(chips).toHaveLength(1);
  });
});

test.describe('performance with a large profile', () => {
  test('3,000 cookies over 150 sites and 1,000 storage keys stay responsive', async ({
    openPanel,
    context,
    site
  }) => {
    test.setTimeout(90_000);
    const cookies = Array.from({ length: 3000 }, (_, i) => ({
      name: `c_${i}`,
      value:
        i % 10 === 0
          ? `eyJhbGciOiJIUzI1NiJ9.eyJpIjo${i}fQ.c2ln`
          : `value_${i}_${'x'.repeat(i % 40)}`,
      // 150 separate sites, 20 each: under Chrome's 180-per-site limit.
      domain: `.perf${i % 150}.test`,
      path: '/',
      expires: Math.floor(Date.now() / 1000) + 86_400 * (1 + (i % 90)),
      secure: i % 3 !== 0,
      httpOnly: i % 5 === 0,
      sameSite: 'Lax' as const
    }));
    await context.addCookies(cookies);
    await site.evaluate(() => {
      for (let i = 0; i < 1000; i += 1)
        localStorage.setItem(`k_${i}`, JSON.stringify({ i, on: i % 2 === 0 }));
    });

    const started = Date.now();
    const panel = await openPanel();
    await expect(row(panel, 'session')).toBeVisible();
    const openMs = Date.now() - started;

    // All sites: 3,000+ cookies grouped under ~150 headings.
    const allStart = Date.now();
    await panel.getByRole('button', { name: 'All sites' }).click();
    await expect(panel.getByTitle(/\d+ sites · 3,?0\d\d cookies/)).toBeVisible({ timeout: 10_000 });
    const allMs = Date.now() - allStart;

    // A search keystroke, timed from input to the list settling.
    const search = panel.getByRole('searchbox', { name: 'Search' });
    const searchStart = Date.now();
    await search.fill('site:perf42.test name:c_*42');
    await expect(row(panel, 'c_42')).toBeVisible();
    const searchMs = Date.now() - searchStart;
    await search.fill('');

    // Main-thread blocking while typing a filter one key at a time: the
    // longest task the browser reports (what makes typing feel stuck).
    await panel.evaluate(() => {
      const w = window as unknown as { longest: number };
      w.longest = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) w.longest = Math.max(w.longest, entry.duration);
      }).observe({ type: 'longtask' });
    });
    await search.click();
    await search.pressSequentially('type:jwt', { delay: 40 });
    await expect(row(panel, 'c_0')).toBeVisible();
    await panel.waitForTimeout(300);
    const longest = await panel.evaluate(() => (window as unknown as { longest: number }).longest);
    await search.fill('');

    // Storage list of 1,000 keys.
    const storageStart = Date.now();
    await panel.getByRole('tab', { name: /Local/ }).click();
    await expect(row(panel, 'k_0')).toBeVisible();
    const storageMs = Date.now() - storageStart;
    // Only the first batch is in the page; the rest load while scrolling.
    expect(await panel.locator('.p-row').count()).toBeLessThanOrEqual(200);
    await expect(panel.getByRole('button', { name: /^Show 200 more of/ })).toBeVisible();
    await scrollTo(panel, 'k_999');

    // A burst of 500 changes from the page settles without freezing.
    await panel.getByRole('tab', { name: /Cookies/ }).click();
    const burstStart = Date.now();
    await site.evaluate(() => {
      for (let i = 0; i < 500; i += 1) document.cookie = `burst_${i}=${i}; path=/`;
    });
    // Chrome keeps at most 180 per site, so the oldest are evicted; the
    // newest must be listed once the burst settles.
    await scrollTo(panel, 'burst_499');
    const burstMs = Date.now() - burstStart;

    const report = {
      openMs,
      allMs,
      searchMs,
      keystrokeWorstMs: Math.round(longest),
      storageMs,
      burstMs
    };
    console.log('performance', JSON.stringify(report));
    test.info().annotations.push({ type: 'performance', description: JSON.stringify(report) });
    expect(openMs).toBeLessThan(3000);
    expect(allMs).toBeLessThan(3000);
    expect(searchMs).toBeLessThan(1500);
    expect(longest).toBeLessThan(400);
    expect(storageMs).toBeLessThan(2000);
    expect(burstMs).toBeLessThan(5000);
  });
});

test.describe('performance with large site data', () => {
  test('a 3,000-record store with a 2 MB record stays quick to list, search and open', async ({
    openPanel,
    site
  }) => {
    test.setTimeout(90_000);
    await site.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('big', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('items');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('items', 'readwrite');
            const store = tx.objectStore('items');
            for (let i = 0; i < 3000; i += 1) {
              store.put(
                {
                  i,
                  url: `https://example.com/path/to/resource/${i}?query=${'q'.repeat(i % 50)}`,
                  tags: Array.from({ length: 20 }, (_, n) => `tag-${n}`)
                },
                `item:${String(i).padStart(4, '0')}`
              );
            }
            // One very large record: 2 MB of text and a 20,000-item array.
            store.put(
              {
                blob: 'x'.repeat(2_000_000),
                rows: Array.from({ length: 20_000 }, (_, n) => ({ n }))
              },
              'huge'
            );
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        })
    );
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Data/ }).click();
    const listStart = Date.now();
    await panel.getByRole('button', { name: /items, 3,001 records/ }).click();
    const records = panel.getByRole('list', { name: 'Records' });
    await expect(records.getByRole('button', { name: 'Record huge' })).toBeVisible();
    const listMs = Date.now() - listStart;
    // The list row carries a preview and a size, not the 2 MB value.
    await expect(records.getByRole('button', { name: 'Record huge' })).toContainText('MB');

    // A search over every key and value.
    const searchStart = Date.now();
    await panel.getByRole('searchbox', { name: 'Search' }).fill('resource/2999?');
    await expect(records.getByRole('button')).toHaveCount(1);
    const searchMs = Date.now() - searchStart;
    await panel.getByRole('searchbox', { name: 'Search' }).fill('');

    // Opening the huge record: capped at 256 KB, said so, still readable.
    const openStart = Date.now();
    await records.getByRole('button', { name: 'Record huge' }).click();
    const record = panel.getByRole('region', { name: 'Record' });
    await expect(record.getByText(/showing the first 256 KB/)).toBeVisible();
    const openMs = Date.now() - openStart;
    // Nothing in the sheet scrolls sideways.
    const overflow = await record
      .locator('.p-sheet-body')
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBe(0);

    console.log('site data performance', JSON.stringify({ listMs, searchMs, openMs }));
    expect(listMs).toBeLessThan(3000);
    expect(searchMs).toBeLessThan(5000);
    expect(openMs).toBeLessThan(3000);
  });
});
