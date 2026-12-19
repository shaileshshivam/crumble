/**
 * Runs the real panel in a normal tab with in-memory Chrome fakes, for UI
 * work without reloading the extension: `npm run preview:ui`.
 */
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createStore } from '../src/core/store';
import { createCookieService } from '../src/services/cookies';
import { createPageStorageService } from '../src/services/page-storage';
import { createPersistence } from '../src/services/persistence';
import { createTabService } from '../src/services/tabs';
import { createInitialState } from '../src/state/app-state';
import { createAppController } from '../src/state/controller';
import type { SiteDataService } from '../src/services/site-data';
import {
  createFakeCookies,
  createFakeScripting,
  createFakeTabs,
  createMemoryArea,
  makeCookie
} from '../src/test/fakes';
import { AppProvider } from '../src/ui/context';
import { Panel } from '../src/ui/Panel';

const now = Math.floor(Date.now() / 1000);
const b64url = (text: string) =>
  btoa(text).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = `${b64url('{"alg":"RS256","typ":"JWT","kid":"k1"}')}.${b64url(
  JSON.stringify({
    sub: 'user_8f2c',
    email: 'dev@example.com',
    roles: ['admin', 'billing'],
    iat: now - 600,
    exp: now + 7200
  })
)}.c2lnbmF0dXJl`;

const fakes = createFakeCookies([
  makeCookie({
    name: '_octo',
    domain: '.github.com',
    value: `GH1.1.379683006.${now - 86400 * 30}`,
    expirationDate: now + 86400 * 330,
    secure: true
  }),
  makeCookie({
    name: 'logged_in',
    domain: '.github.com',
    value: 'yes',
    expirationDate: now + 86400 * 365,
    secure: true,
    httpOnly: true
  }),
  makeCookie({
    name: 'color_mode',
    domain: '.github.com',
    value: encodeURIComponent(
      JSON.stringify({
        color_mode: 'auto',
        light_theme: { name: 'light', color_mode: 'light' },
        dark_theme: { name: 'dark', color_mode: 'dark' }
      })
    ),
    secure: true
  }),
  makeCookie({
    name: 'auth_token',
    domain: 'github.com',
    value: jwt,
    secure: true,
    httpOnly: true,
    sameSite: 'strict'
  }),
  makeCookie({
    name: '_gh_sess',
    domain: 'github.com',
    value: btoa('{"session_id":"8f2c1e9a","last_write":1734512345678,"remember":true}'),
    secure: true,
    httpOnly: true
  }),
  makeCookie({
    name: 'has_recent_activity',
    domain: 'github.com',
    value: '1',
    expirationDate: now + 3120,
    secure: true
  }),
  makeCookie({ name: 'tz', domain: 'github.com', value: 'Asia%2FCalcutta', secure: true }),
  makeCookie({
    name: 'GHCC',
    domain: '.github.com',
    value: 'Required:1-Analytics:0-SocialMedia:0-Advertising:0',
    sameSite: 'unspecified',
    expirationDate: now + 86400 * 180
  }),
  makeCookie({
    name: '_device_id',
    domain: 'github.com',
    value: 'f3a9c27e1b8d4e6a9c05d7b2e4f18a63',
    expirationDate: now + 86400 * 365,
    secure: true,
    httpOnly: true
  }),
  makeCookie({ name: 'preferred_color_mode', domain: 'github.com', value: 'light', secure: true }),
  makeCookie({
    name: '__Host-embed_sid',
    domain: 'viewscreen.githubusercontent.com',
    value: 'v1.c9e2f0a17b',
    secure: true,
    httpOnly: true,
    sameSite: 'no_restriction',
    partitionKey: { topLevelSite: 'https://github.com' }
  }),
  makeCookie({
    name: 'NID',
    domain: '.google.com',
    value: '511=abc',
    expirationDate: now + 86400 * 180,
    secure: true
  }),
  makeCookie({
    name: '__Secure-3PSID',
    domain: '.google.com',
    value: 'g.a000kQh2x9',
    expirationDate: now + 86400 * 400,
    secure: true,
    httpOnly: true,
    sameSite: 'no_restriction'
  }),
  makeCookie({
    name: '__Host-GAPS',
    domain: 'accounts.google.com',
    value: '1:Ksd8_v2',
    expirationDate: now + 86400 * 365,
    secure: true,
    httpOnly: true
  }),
  makeCookie({
    name: 'user_session_hint',
    domain: 'api.github.com',
    value: 'ok',
    secure: true,
    sameSite: 'lax'
  }),
  makeCookie({
    name: '__stripe_mid',
    domain: '.stripe.com',
    value: 'b8f1e0f2-4a77-4f0c-9a1d-7d1c4a3b9e21',
    expirationDate: now + 86400 * 365,
    secure: false,
    sameSite: 'lax'
  }),
  makeCookie({
    name: 'm',
    domain: 'm.stripe.network',
    value: 'f5b1c2d3',
    expirationDate: now + 86400 * 730,
    secure: true,
    sameSite: 'no_restriction'
  }),
  makeCookie({
    name: 'dev_session',
    domain: 'app.localhost',
    value: '{"user":"dev","role":"admin"}',
    secure: false,
    sameSite: 'lax'
  })
]);

const scripting = createFakeScripting({
  0: {
    origin: 'https://github.com',
    local: [
      { key: 'jump_to:page_views', value: '{"github/docs":4,"vercel/next.js":2}' },
      { key: 'ref-selector:history', value: '["main","release/2.4"]' },
      { key: 'theme-preference', value: 'light' },
      { key: 'copilot:dismissed', value: 'true' }
    ],
    session: [{ key: 'soft-nav:marker', value: String(Date.now()) }]
  },
  2: { origin: 'https://viewscreen.githubusercontent.com', local: [{ key: 'embed:v', value: '3' }] }
});

/** Sample IndexedDB and Cache Storage for the preview. */
const previewRecords = Array.from({ length: 1234 }, (_, i) => {
  const key =
    i === 0
      ? 'StoredCacheHitCounters::https://mail.example.com/mail/u/0/#inbox/thread-f%3A1790000000000000000'
      : `msg_${String(i + 1).padStart(4, '0')}`;
  return {
    key,
    value: JSON.stringify({
      id: key,
      url: 'https://mail.example.com/mail/u/0/#inbox?compose=new&view=cm&fs=1&tf=1',
      thread: 'crumble#12',
      body: i % 3 === 0 ? 'Looks good to me, merging after CI.' : 'Can we split this into two PRs?',
      sentAt: new Date(Date.UTC(2026, 11, 1 + (i % 28), 9, i % 60)).toISOString(),
      attachment: i % 5 === 0 ? '[Blob image/png, 18234 bytes]' : null,
      ...(i === 0
        ? {
            longText: 'lorem ipsum dolor sit amet '.repeat(120),
            items: Array.from({ length: 900 }, (_, n) => ({ n, label: `item ${n}` }))
          }
        : {})
    })
  };
});
const previewSiteData: SiteDataService = {
  databases: async () => ({
    origin: 'https://github.com',
    databases: [
      {
        name: 'notifications',
        version: 4,
        stores: [
          {
            name: 'messages',
            keyPath: 'id',
            autoIncrement: false,
            indexes: ['by_thread', 'by_date'],
            count: previewRecords.length
          },
          { name: 'threads', keyPath: 'id', autoIncrement: false, indexes: [], count: 9 }
        ]
      },
      {
        name: 'keyval-store',
        version: 1,
        stores: [{ name: 'keyval', keyPath: null, autoIncrement: false, indexes: [], count: 3 }]
      }
    ]
  }),
  records: async (_tab, _db, _store, offset, query = '') => {
    const q = query.toLowerCase();
    // offset is a position: carry on from there.
    const all = previewRecords
      .map((record, position) => ({ ...record, position }))
      .slice(offset)
      .filter((r) => !q || r.key.toLowerCase().includes(q) || r.value.toLowerCase().includes(q));
    const page = all.slice(0, 50);
    const last = page.at(-1);
    return {
      total: previewRecords.length,
      records: page.map((r) => ({
        position: r.position,
        key: r.key,
        keyId: `s:${r.key}`,
        preview: r.value.slice(0, 160),
        size: new TextEncoder().encode(r.value).byteLength
      })),
      more: all.length > 50,
      next: last ? last.position + 1 : previewRecords.length,
      partial: false,
      scanned: 0
    };
  },
  record: async (_tab, _db, _store, record) => {
    const value = previewRecords[record.position]!.value;
    return { key: record.key, value, truncated: false, length: value.length };
  },
  caches: async () => ({
    origin: 'https://github.com',
    caches: [
      { name: 'workbox-precache-v2', count: 38 },
      { name: 'api-responses', count: 2 }
    ]
  }),
  cacheEntries: async () => ({
    total: 2,
    matched: 2,
    entries: [
      { url: 'https://github.com/api/notifications?all=false', method: 'GET', index: 0 },
      { url: 'https://github.com/assets/logo.png', method: 'GET', index: 1 }
    ]
  }),
  cacheResponse: async (_tab, _cache, entry) =>
    entry.url.endsWith('.png')
      ? {
          status: 200,
          statusText: 'OK',
          type: 'basic',
          headers: [['content-type', 'image/png']],
          body: null,
          bodyNote: 'Not shown (image/png).',
          bodySize: null
        }
      : {
          status: 200,
          statusText: 'OK',
          type: 'basic',
          headers: [
            ['content-type', 'application/json; charset=utf-8'],
            ['cache-control', 'max-age=60'],
            ['date', 'Fri, 18 Dec 2026 09:00:00 GMT'],
            [
              'content-security-policy',
              "default-src 'none'; base-uri 'self'; connect-src 'self' https://api.github.com https://collector.github.com wss://alive.github.com; img-src 'self' data: https://avatars.githubusercontent.com"
            ]
          ],
          body: JSON.stringify({ unread: 3, items: [{ id: 1, reason: 'review_requested' }] }),
          bodyNote: '',
          bodySize: 58
        }
};

const store = createStore(createInitialState());
const controller = createAppController(store, {
  cookies: createCookieService(fakes.api, () => undefined),
  tabs: createTabService(
    createFakeTabs({ url: 'https://github.com/shaileshshivam/crumble' }).api,
    undefined
  ),
  pageStorage: createPageStorageService(scripting.api),
  siteData: previewSiteData,
  persistence: createPersistence(createMemoryArea(), createMemoryArea()),
  download: async (filename, data) => {
    console.info('download', filename, data);
    return true;
  },
  copy: async (text) => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    return true;
  }
});

Object.assign(window, { crumble: { store, controller, fakes } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider store={store} controller={controller}>
      <Panel />
    </AppProvider>
  </StrictMode>
);
void controller.start();
