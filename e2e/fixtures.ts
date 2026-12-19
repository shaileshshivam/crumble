import {
  test as base,
  chromium,
  type BrowserContext,
  type Page,
  type Worker
} from '@playwright/test';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startSite } from './site';

const root = resolve(import.meta.dirname, '..');

/** dist/ as shipped, or a copy with site access already granted. */
export function extensionDir(variant: 'shipped' | 'granted'): string {
  const dist = join(root, 'dist');
  if (variant === 'shipped') return dist;
  const dir = join(root, 'test-results', 'dist-granted');
  rmSync(dir, { recursive: true, force: true });
  cpSync(dist, dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  // Automation can't click Chrome's permission prompt, so pre-grant here.
  manifest.host_permissions = ['<all_urls>'];
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

interface Fixtures {
  variant: 'shipped' | 'granted';
  siteUrl: string;
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  site: Page;
  /** Opens the panel pinned to the site tab (?tab=<id>). */
  openPanel: () => Promise<Page>;
  errors: string[];
}

export const test = base.extend<Fixtures>({
  variant: ['granted', { option: true }],
  siteUrl: async ({}, use) => {
    const { server, port } = await startSite();
    await use(`http://app.crumble.test:${port}/`);
    server.close();
  },
  errors: async ({}, use) => {
    await use([]);
  },
  context: async ({ variant, errors }, use) => {
    const dir = extensionDir(variant);
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${dir}`,
        `--load-extension=${dir}`,
        '--host-resolver-rules=MAP *.crumble.test 127.0.0.1, MAP crumble.test 127.0.0.1, MAP *.othersite.test 127.0.0.1'
      ]
    });
    context.on('weberror', (error) => errors.push(String(error.error())));
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(worker);
  },
  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },
  site: async ({ context, siteUrl }, use) => {
    const page = await context.newPage();
    await page.goto(siteUrl);
    await use(page);
  },
  openPanel: async ({ context, worker, extensionId, site, errors }, use) => {
    await use(async () => {
      const siteUrl = site.url();
      const tabId = await worker.evaluate(async (url) => {
        const [tab] = await chrome.tabs.query({ url });
        return tab?.id;
      }, siteUrl);
      const panel = await context.newPage();
      panel.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      panel.on('pageerror', (error) => errors.push(error.message));
      await panel.goto(`chrome-extension://${extensionId}/index.html?tab=${tabId}`);
      return panel;
    });
  }
});

export { expect } from '@playwright/test';
