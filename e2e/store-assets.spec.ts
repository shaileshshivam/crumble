// Chrome Web Store screenshots and promo tile, from the real extension on
// the test site. Run on demand: STORE_ASSETS=1 npm run store:assets
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from './fixtures';

const OUT = resolve(import.meta.dirname, '..', 'store');
const ICON = readFileSync(resolve(import.meta.dirname, '..', 'icons', 'icon128.png')).toString(
  'base64'
);

test.skip(!process.env.STORE_ASSETS, 'Store assets are made on demand (STORE_ASSETS=1).');

const PANEL = { width: 420, height: 720 };

/** The panel beside a headline, at the store's 1280×800. */
async function compose(page: Page, panelPng: Buffer, title: string, text: string, file: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`<!doctype html><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1280px; height: 800px; display: flex; align-items: center; gap: 72px;
      padding: 0 96px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      background: radial-gradient(circle at 15% 20%, oklch(0.95 0.04 275), transparent 55%),
        oklch(0.985 0.006 275); color: oklch(0.22 0.014 270); }
    .copy { flex: 1; }
    .brand { display: flex; align-items: center; gap: 12px; font-weight: 600; font-size: 22px;
      margin-bottom: 36px; }
    .brand img { width: 40px; height: 40px; }
    h1 { font-size: 46px; line-height: 1.12; letter-spacing: -0.02em; font-weight: 700; }
    p { margin-top: 20px; font-size: 21px; line-height: 1.5; color: oklch(0.45 0.02 270); }
    .frame { flex: none; width: ${PANEL.width + 2}px; border-radius: 16px; overflow: hidden;
      border: 1px solid oklch(0.88 0.01 270); background: white;
      box-shadow: 0 30px 60px -20px oklch(0.3 0.08 275 / 0.35); }
    .frame img { display: block; width: ${PANEL.width}px; height: ${PANEL.height}px; }
  </style>
  <div class="copy">
    <div class="brand"><img src="data:image/png;base64,${ICON}">Crumble</div>
    <h1>${title}</h1><p>${text}</p>
  </div>
  <div class="frame"><img src="data:image/png;base64,${panelPng.toString('base64')}"></div>`);
  await page.screenshot({ path: `${OUT}/${file}` });
}

test('store screenshots and promo tile', async ({ openPanel, site, context }) => {
  await site.evaluate(
    () =>
      new Promise<void>((done) => {
        for (const cookie of [
          '_ga=GA1.2.1849302211.1766130000; Max-Age=31536000; Path=/',
          'consent=%7B%22analytics%22%3Atrue%2C%22ads%22%3Afalse%7D; Max-Age=31536000; Path=/',
          'csrf_token=9f8c2d1e7b6a; Path=/; SameSite=Strict',
          'theme=dark; Max-Age=2592000; Path=/',
          'cart_id=c_51f0a2; Max-Age=604800; Path=/'
        ])
          document.cookie = cookie;
        localStorage.setItem(
          'user',
          JSON.stringify({ id: 42, name: 'Ada', roles: ['admin', 'editor'], beta: true })
        );
        localStorage.setItem('last_seen', String(Date.now()));
        const open = indexedDB.open('shop', 3);
        open.onupgradeneeded = () => {
          const store = open.result.createObjectStore('orders', { keyPath: 'id' });
          store.createIndex('by_status', 'status');
          open.result.createObjectStore('drafts', { autoIncrement: true });
        };
        open.onsuccess = () => {
          const tx = open.result.transaction('orders', 'readwrite');
          const items = ['Notebook', 'Desk lamp', 'Headphones', 'Mug', 'Backpack'];
          for (let i = 1; i <= 128; i += 1)
            tx.objectStore('orders').put({
              id: `ord_${String(1000 + i)}`,
              status: i % 3 ? 'shipped' : 'pending',
              total: Math.round(((i * 37) % 200) + 9.99),
              items: [{ sku: `SKU-${i % 17}`, name: items[i % 5], qty: (i % 3) + 1 }],
              placed: new Date(Date.UTC(2026, 10, (i % 28) + 1)).toISOString()
            });
          tx.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      })
  );
  await site.reload();

  const panel = await openPanel();
  await panel.setViewportSize(PANEL);
  await panel.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const capture = async () => {
    await panel.waitForTimeout(400);
    return panel.screenshot({ animations: 'disabled' });
  };
  const canvas = await context.newPage();

  // 1. The list.
  await expect(panel.locator('.p-row-name', { hasText: /^session$/ })).toBeVisible();
  await compose(
    canvas,
    await capture(),
    'Every cookie on the page, in plain sight.',
    'Cookies, localStorage, sessionStorage and site data for the site you’re on, in the side panel. Types, flags and sizes at a glance.',
    'screenshot-1-list.png'
  );

  // 2. A JWT, decoded.
  await panel
    .locator('.p-row-main', { hasText: /^session/ })
    .first()
    .click();
  const sheet = panel.getByRole('region', { name: 'Details' });
  await expect(sheet.getByText('user-42').first()).toBeVisible();
  await compose(
    canvas,
    await capture(),
    'Tokens and JSON, decoded.',
    'JWTs show their header and claims with readable dates and expiry. Copy any value, path or branch in one click.',
    'screenshot-2-jwt.png'
  );
  await sheet.locator('.p-back').click();

  // 3. The editor, checking what browsers would refuse.
  await panel.getByRole('button', { name: 'Add cookie' }).click();
  await panel.getByRole('textbox', { name: 'Name' }).fill('promo code');
  await panel.getByRole('textbox', { name: 'Value' }).fill('WINTER25');
  await panel.locator('form').getByRole('button', { name: 'Add cookie' }).click();
  await expect(panel.getByRole('alert').first()).toBeVisible();
  await compose(
    canvas,
    await capture(),
    'Edit with guard rails.',
    'The editor explains what a browser would reject before you save. Every delete and reset can be undone.',
    'screenshot-3-edit.png'
  );
  await panel.keyboard.press('Escape');
  await panel.keyboard.press('Escape');

  // 4. Site data.
  await panel.getByRole('tab', { name: /Data/ }).click();
  await panel.getByRole('button', { name: /orders, 128 records/ }).click();
  await expect(
    panel.getByRole('list', { name: 'Records' }).locator('.p-row-main').first()
  ).toBeVisible();
  await compose(
    canvas,
    await capture(),
    'IndexedDB and Cache Storage, read-only.',
    'Browse databases, stores and cached responses. Large stores page in and search as you type; nothing is ever written.',
    'screenshot-4-data.png'
  );

  // Small promo tile, 440×280.
  await canvas.setViewportSize({ width: 440, height: 280 });
  await canvas.setContent(`<!doctype html><style>
    * { margin: 0; box-sizing: border-box; }
    body { width: 440px; height: 280px; display: flex; flex-direction: column; justify-content: center;
      padding: 0 40px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      background: radial-gradient(circle at 85% 15%, oklch(0.7 0.15 275 / 0.45), transparent 60%),
        oklch(0.24 0.05 275); color: white; }
    .brand { display: flex; align-items: center; gap: 14px; font-size: 34px; font-weight: 700;
      letter-spacing: -0.02em; }
    .brand img { width: 56px; height: 56px; }
    p { margin-top: 18px; font-size: 18px; line-height: 1.4; color: oklch(0.88 0.03 275); }
  </style><div class="brand"><img src="data:image/png;base64,${ICON}">Crumble</div>
  <p>Cookies, storage and site data,<br>decoded in the side panel.</p>`);
  await canvas.screenshot({ path: `${OUT}/promo-small-440x280.png` });
});
