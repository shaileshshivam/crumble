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

const store = createStore(createInitialState());
const controller = createAppController(store, {
  cookies: createCookieService(fakes.api, () => undefined),
  tabs: createTabService(
    createFakeTabs({ url: 'https://github.com/shaileshshivam/crumble' }).api,
    undefined
  ),
  pageStorage: createPageStorageService(scripting.api),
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
