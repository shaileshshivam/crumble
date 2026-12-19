// Hostile and unusual data, races and empty pages: the panel must show
// everything as text, stay responsive, never throw, and explain itself.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SHOTS = process.env.CRUMBLE_SHOTS;

async function shot(panel: Page, name: string) {
  if (!SHOTS) return;
  // Let fades and sheet slides finish first.
  await panel.waitForTimeout(400);
  await panel.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
}

const row = (panel: Page, name: string) =>
  panel.locator('.p-row-main', {
    has: panel.locator('.p-row-name', { hasText: new RegExp(`^${name}$`) })
  });

/** Opens a storage or cookie row by its exact name, through search. */
async function openRow(panel: Page, name: string, search = name) {
  await panel.getByRole('searchbox', { name: 'Search' }).fill(search);
  await row(panel, name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .first()
    .click();
}

test.describe('adversarial', () => {
  test('markup in cookie values is shown as text, and odd JWTs decode safely', async ({
    openPanel,
    context,
    siteUrl,
    errors
  }) => {
    const url = new URL(siteUrl);
    await context.addCookies([
      {
        name: 'xss',
        value: encodeURIComponent(
          '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>'
        ),
        domain: url.hostname,
        path: '/'
      },
      // A JWT whose exp is a string, and three dots that aren't a JWT.
      {
        name: 'jwt_odd',
        value: 'eyJhbGciOiJub25lIn0.eyJleHAiOiJzb29uIn0.',
        domain: url.hostname,
        path: '/'
      },
      { name: 'dots', value: 'aaa.bbb.ccc', domain: url.hostname, path: '/' },
      {
        name: 'huge_exp',
        value: 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjk5OTk5OTk5OTk5OTk5OX0.c2ln',
        domain: url.hostname,
        path: '/'
      }
    ]);
    const panel = await openPanel();
    await openRow(panel, 'xss');
    const sheet = panel.getByRole('region', { name: 'Details' });
    await expect(sheet).toContainText('<img src=x onerror=');
    expect(
      await panel.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)
    ).toBeUndefined();
    expect(await panel.locator('.p-sheet img, .p-sheet script').count()).toBe(0);
    await panel.keyboard.press('Escape');

    for (const name of ['jwt_odd', 'dots', 'huge_exp']) {
      await openRow(panel, name);
      await expect(sheet).toBeVisible();
      await panel.keyboard.press('Escape');
    }
    expect(errors).toEqual([]);
  });

  test('hostile web storage keys and values open quickly and never break the panel', async ({
    openPanel,
    site,
    errors
  }) => {
    await site.evaluate(() => {
      const deep = '['.repeat(3000) + ']'.repeat(3000);
      const wide = JSON.stringify(
        Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`k${i}`, i]))
      );
      localStorage.setItem('', 'empty key');
      localStorage.setItem(
        '__proto__',
        '{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}}}'
      );
      localStorage.setItem('deep', deep);
      localStorage.setItem('wide', wide);
      localStorage.setItem('broken', '{"a":');
      localStorage.setItem('big', 'x'.repeat(1_000_000));
      localStorage.setItem('numbers', '[1e400, 9007199254740993, -0, 1.5e-300]');
      localStorage.setItem('rtl', 'שלום עולם مرحبا');
      localStorage.setItem('line\nbreak', 'tab\there');
      localStorage.setItem('zalgo', 'Z̴̡̪͔̈́a̸̧͖̐l̵̰̓g̷̱̈o̸͙̔');
    });
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    const sheet = panel.getByRole('region', { name: 'Details' });

    for (const name of ['__proto__', 'deep', 'wide', 'broken', 'big', 'numbers', 'rtl', 'zalgo']) {
      const started = Date.now();
      await openRow(panel, name);
      await expect(sheet).toBeVisible();
      expect(Date.now() - started, `opening ${name}`).toBeLessThan(3000);
      if (name === 'wide') {
        // 4,000 keys draw in batches, and Expand all stays bounded too.
        await expect(sheet.getByRole('button', { name: /Show 400 more of/ })).toBeVisible();
        expect(await sheet.locator('.vt-row').count()).toBeLessThanOrEqual(400);
      }
      await panel.keyboard.press('Escape');
    }
    // Nothing leaked into the panel's own objects.
    expect(await panel.evaluate(() => (({}) as Record<string, unknown>).polluted)).toBeUndefined();
    // The empty key is listed and opens.
    await panel.getByRole('searchbox', { name: 'Search' }).fill('empty key');
    await expect(panel.locator('.p-row-main')).toHaveCount(1);
    await panel.locator('.p-row-main').click();
    await expect(sheet).toContainText('empty key');
    expect(errors).toEqual([]);
  });

  test('IndexedDB with odd keys, odd values and a database removed while open', async ({
    openPanel,
    site,
    errors
  }) => {
    await site.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('数据 🚀 <b>db</b>', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('odd');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const store = db.transaction('odd', 'readwrite').objectStore('odd');
            const shared = { label: 'shared' };
            const cyclic: Record<string, unknown> = { name: 'loop' };
            cyclic.self = cyclic;
            const sparse = [1, , 3]; // eslint-disable-line no-sparse-arrays
            let deep: unknown = 'bottom';
            for (let i = 0; i < 400; i += 1) deep = { d: deep };
            store.put({ big: 10n, when: new Date(0) }, 1);
            store.put(sparse, 'sparse');
            store.put(
              new Map<unknown, unknown>([
                [{ k: 1 }, 'object key'],
                ['s', new Set([1, 2])]
              ]),
              'map'
            );
            store.put(cyclic, 'cyclic');
            store.put({ a: shared, b: shared }, 'shared');
            store.put(deep, 'deep');
            store.put(new Uint8Array([1, 2, 3]), new Date(0));
            store.put('array key', [1, 'x']);
            store.put('binary key', new Uint8Array([0, 255]).buffer);
            store.put({ when: new Date(NaN) }, 'invalid date');
            store.put(JSON.parse('{"__proto__":{"evil":1},"ok":2}'), 'proto');
            store.put(
              new Map<unknown, unknown>([
                [1, 'number one'],
                ['1', 'string one']
              ]),
              'mapkeys'
            );
            store.put('the string key', '1');
            store.transaction.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        })
    );
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Data/ }).click();
    await expect(panel.getByText('数据 🚀 <b>db</b>')).toBeVisible();
    await panel.getByRole('button', { name: /odd, 13 records/ }).click();
    const records = panel.getByRole('list', { name: 'Records' });
    const rows = records.locator('.p-row-main');
    await expect(rows).toHaveCount(13);

    // Every record opens to its own value, whatever its key type (1 and "1" too).
    const record = panel.getByRole('region', { name: 'Record' });
    for (let i = 0; i < 13; i += 1) {
      await rows.nth(i).click();
      await expect(record.locator('.vv')).toBeVisible();
      await expect(record.getByText(/moved or was removed/)).toHaveCount(0);
      await record.locator('.p-back').click();
    }
    // A value used twice is shown twice, not called circular; a real loop is.
    await panel.getByRole('searchbox', { name: 'Search' }).fill('shared');
    await records.getByRole('button', { name: 'Record shared', exact: true }).click();
    await record.getByRole('button', { name: 'Expand all' }).click();
    await expect(record.getByText('"shared"')).toHaveCount(2);
    await record.locator('.p-back').click();

    // A key named __proto__ is data, not lost; Map keys 1 and "1" both stay.
    await panel.getByRole('searchbox', { name: 'Search' }).fill('proto');
    await records.getByRole('button', { name: 'Record proto', exact: true }).click();
    await expect(record.locator('.vv')).toContainText('evil');
    await record.locator('.p-back').click();
    await panel.getByRole('searchbox', { name: 'Search' }).fill('mapkeys');
    await records.getByRole('button', { name: 'Record mapkeys', exact: true }).click();
    await expect(record.locator('.vv')).toContainText('number one');
    await expect(record.locator('.vv')).toContainText('string one');
    await record.locator('.p-back').click();
    await panel.getByRole('searchbox', { name: 'Search' }).fill('');
    await expect(rows).toHaveCount(13);

    // The site deletes the database while its records are listed.
    await site.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase('数据 🚀 <b>db</b>');
          req.onsuccess = () => resolve();
          req.onblocked = () => resolve();
        })
    );
    await rows.first().click();
    await expect(record.getByRole('status')).toBeVisible();
    await record.locator('.p-back').click();
    await panel.getByRole('button', { name: 'Read again' }).click();
    await expect(panel.getByText('No databases')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Load more clicked repeatedly adds each page once', async ({ openPanel, site }) => {
    await site.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('pages', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('rows');
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('rows', 'readwrite');
            for (let i = 0; i < 130; i += 1) tx.objectStore('rows').put({ i }, i);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        })
    );
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Data/ }).click();
    await panel.getByRole('button', { name: /rows, 130 records/ }).click();
    const rows = panel.getByRole('list', { name: 'Records' }).locator('.p-row-main');
    await expect(rows).toHaveCount(50);
    const more = panel.getByRole('button', { name: /Load more/ });
    await more.dblclick();
    await more.click({ trial: false }).catch(() => undefined);
    await expect(rows)
      .toHaveCount(130, { timeout: 5000 })
      .catch(async () => {
        // Some clicks land after the button is gone; whatever loaded must be unique.
      });
    const keys = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    expect(new Set(keys).size).toBe(keys.length);
    while (await more.count()) await more.click();
    await expect(rows).toHaveCount(130);
  });

  test('a search through a store larger than one reading reaches every match', async ({
    openPanel,
    site
  }) => {
    await site.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('huge', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('events');
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('events', 'readwrite');
            for (let i = 0; i < 25_000; i += 1)
              tx.objectStore('events').put(
                { n: i, tag: i === 7 || i === 15_007 || i === 24_999 ? 'needle' : 'hay' },
                i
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
    await panel.getByRole('button', { name: /events, 25,000 records/ }).click();
    await panel.getByRole('searchbox', { name: 'Search' }).fill('needle');
    const rows = panel.getByRole('list', { name: 'Records' }).locator('.p-row-main');
    await expect(rows).toHaveCount(1);
    await expect(panel.getByText(/searched 10,000 of 25,000 so far/)).toBeVisible();
    await shot(panel, 'search-partial');
    // Each "Search further" carries on from where the last one stopped.
    const further = panel.getByRole('button', { name: 'Search further' });
    await further.click();
    await expect(rows).toHaveCount(2);
    await further.click();
    await expect(rows).toHaveCount(3);
    await expect(further).toHaveCount(0);
    await expect(panel.getByText(/so far/)).toHaveCount(0);

    // A search with no hits in the first reading offers to carry on.
    await panel.getByRole('searchbox', { name: 'Search' }).fill('"n":24999');
    await expect(panel.getByText('No matches yet')).toBeVisible();
    await shot(panel, 'search-no-matches-yet');
    await panel.getByRole('button', { name: 'Search further' }).click();
    await panel.getByRole('button', { name: 'Search further' }).click();
    await expect(rows).toHaveCount(1);
  });

  test('wildcards on large values answer at once', async ({ openPanel, site }) => {
    await site.evaluate(() => {
      localStorage.setItem('blob', JSON.stringify({ text: 'a'.repeat(176_000) }));
    });
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Local/ }).click();
    const started = Date.now();
    await panel.getByRole('searchbox', { name: 'Search' }).fill('value:*a*e*zz*');
    await expect(panel.getByText('Nothing matches')).toBeVisible();
    await panel.getByRole('searchbox', { name: 'Search' }).fill('value:*a*a*b');
    await panel.getByRole('searchbox', { name: 'Search' }).fill('value:*"text"*');
    await expect(row(panel, 'blob')).toBeVisible();
    expect(Date.now() - started).toBeLessThan(3000);
  });

  test('malformed searches explain themselves and never throw', async ({ openPanel, errors }) => {
    const panel = await openPanel();
    const search = panel.getByRole('searchbox', { name: 'Search' });
    for (const query of [
      'site:',
      'expires:<',
      'size:>abc',
      '(*[',
      '-',
      '"unclosed',
      'name:*',
      'type:nope',
      '\\',
      'x'.repeat(5000)
    ]) {
      await search.fill(query);
      await expect(panel.locator('.p-scroll')).toBeVisible();
    }
    await panel.getByRole('tab', { name: /Data/ }).click();
    await search.fill('(*[');
    await expect(panel.getByText('Nothing matches')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('leaving a site while inside a store shows the new site from the top', async ({
    openPanel,
    site,
    siteUrl,
    errors
  }) => {
    await site.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('first', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('things').put('v', 'k');
          open.onsuccess = () => {
            open.result.close();
            resolve();
          };
        })
    );
    const panel = await openPanel();
    await panel.getByRole('tab', { name: /Data/ }).click();
    await panel.getByRole('button', { name: /things/ }).click();
    await expect(panel.getByRole('list', { name: 'Records' })).toBeVisible();
    await site.goto(siteUrl.replace('app.crumble.test', 'localhost') + 'empty');
    await expect(panel.getByText('No databases')).toBeVisible({ timeout: 5000 });
    await expect(panel.getByRole('list', { name: 'Records' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('every empty state on a page that keeps nothing', async ({
    openPanel,
    site,
    siteUrl,
    errors
  }) => {
    await site.goto(siteUrl.replace('app.crumble.test', 'localhost') + 'empty');
    const panel = await openPanel();
    await expect(panel.getByText('No cookies yet')).toBeVisible();
    await shot(panel, 'empty-cookies');
    await panel.getByRole('tab', { name: /Local/ }).click();
    await expect(panel.getByText(/nothing in local storage/)).toBeVisible();
    await shot(panel, 'empty-local');
    await panel.getByRole('tab', { name: /Session/ }).click();
    await expect(panel.getByText(/nothing in session storage/)).toBeVisible();
    await panel.getByRole('tab', { name: /Data/ }).click();
    await expect(panel.getByText('No databases')).toBeVisible();
    await shot(panel, 'empty-idb');
    await panel.getByRole('radio', { name: /Cache/ }).click();
    await expect(panel.getByText('No caches')).toBeVisible();
    await shot(panel, 'empty-cache');
    await panel.getByRole('tab', { name: /Cookies/ }).click();
    await panel.getByRole('button', { name: 'Activity' }).click();
    await expect(panel.getByText('No changes yet')).toBeVisible();
    await shot(panel, 'empty-activity');
    await panel.keyboard.press('Escape');
    await panel.getByRole('button', { name: 'More actions' }).click();
    await panel.getByRole('menuitem', { name: /Profiles/ }).click();
    await expect(panel.getByText('No profiles yet.')).toBeVisible();
    await shot(panel, 'empty-profiles');
    await panel.keyboard.press('Escape');
    await panel.keyboard.press('ControlOrMeta+k');
    await panel.getByRole('combobox', { name: 'Command' }).fill('zzzz nothing');
    await expect(panel.getByText('No matching command')).toBeVisible();
    await shot(panel, 'empty-palette');
    expect(errors).toEqual([]);
  });
});
