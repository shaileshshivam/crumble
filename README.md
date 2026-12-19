# Crumble

**Cookies, web storage, IndexedDB and Cache Storage for the page you're on, in Chrome's side panel.**

<p align="center"><img src="store/screenshot-1-list.png" alt="Crumble's cookie list in the side panel" width="760"></p>

Crumble shows what a site keeps in your browser and lets you change it. It decodes values, explains what the browser will do with them, and makes every change undoable. It has no servers and makes no network requests. Nothing you see in it leaves your computer.

- [Features](#features)
- [Install](#install)
- [Using Crumble](#using-crumble)
- [Search filters](#search-filters)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Permissions and privacy](#permissions-and-privacy)
- [Development](#development)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Design system](#design-system)

---

## Features

The panel has four tabs: **Cookies**, **Local** (localStorage), **Session** (sessionStorage) and **Data** (IndexedDB and Cache Storage). Each shows the site in the active tab, and follows you as you switch tabs.

### Cookies

- **This site or all sites.** Crumble applies the browser's rules for host-only, domain and partitioned (CHIPS) cookies, and uses the right cookie store in incognito. All sites groups cookies under one heading per site, sorted by name or by count, with actions for each site.
- **Live updates.** Changes the page makes appear at once and are briefly highlighted. After you change something the open page hasn't picked up, Crumble offers to reload it.
- **Editing that catches silent rejections.** Validation flags what browsers drop without telling you: `__Host-` and `__Secure-` prefix rules, `SameSite=None` or Partitioned without Secure, a past expiry, or more than 4 KB. JSON is checked as you type. Values can be URL- or Base64-encoded and decoded in place, and a JWT's payload can be edited directly. Expiry presets are one click away.
- **Quick toggles.** Pinned on/off values (`true`/`false`, `1`/`0`, `yes`/`no`) appear as switches above the list.
- **Locks.** If the site changes a locked cookie while the panel is open, Crumble puts the locked value back.
- **Warnings that state facts.** For example: a cookie without Secure on an https site, or SameSite left unset. No guesses about intent.

### Reading values

- **Decoding**: JWT (header, payload, expiry, and a note that the signature isn't verified), JSON, form-encoded pairs, and values wrapped in URL encoding, base64 or base64url, quotes, Express `j:`/`s:` or Rails `--digest` signing.
- **Tree, highlighted JSON and raw views.** `exp`, `iat`, `nbf` and timestamps inside ids are shown as readable dates.
- **Built for large values.** Long strings sit under their key at full width and wrap at `/`, `.` and `:` rather than mid-word. Strings over 600 characters fold, and big trees and JSON draw in batches, so a large value never freezes the panel.
- **Copy anything**: a whole value, any subtree, a key, a `"key": value` entry, or its JSONPath, jq or JavaScript path.

### Web storage (Local and Session)

- localStorage and sessionStorage for the page and its embedded frames, with add, edit, delete, pins, import and export.
- **Live while open.** Changes the page makes show up within a second. This applies only to the tab you're inspecting, and only while the list is open.

### Site data (the Data tab)

Read-only. Crumble never writes here, and reading never creates or upgrades a database.

- **IndexedDB or Cache Storage**, switched beside the site name (IndexedDB first, each with its count): every database with its version and object stores (record count, key path, indexes), or every cache with its number of requests. Empty stores and caches are drawn quieter.
- **Records**: 50 at a time with **Load more**, each with a one-line preview and its size. Opening a record reads its whole value into the viewer, decoded as a tree up to 256 KB. Larger values are cut off; the viewer says so, and copying says it copies the first 256 KB.
- **Cached responses**: requests 100 at a time. A response opens to its status, headers and text body.
- **Search**: in the overview, search matches database, store and cache names. Inside a store it matches keys and values, 10,000 records per reading; on bigger stores, **Search further** carries on from where it stopped. Inside a cache it matches URLs.
- Dates (invalid ones too), Blobs, Files, ArrayBuffers and typed arrays (with their first bytes), Maps (as key and value pairs, whatever the key type) and Sets are described rather than lost. A value used twice shows twice; only a real loop is called circular.
- If the site removes a store or cache while it's open, **Read again** returns to the list. A page that doesn't answer (paused in the debugger, or showing a dialog) gets a message after 20 seconds instead of a spinner forever.

### Understanding what's happening

- **Activity**: a timeline of cookies set, changed and removed, and whether the site or Crumble made the change.
- **Record and compare**: record a sign-in or checkout, then see exactly what changed and restore any step.
- **Will it be sent?**: for any URL and context (same site, a link from another site, or embedded), which cookies go with the request, and why the others don't.
- **Size and limits**: each cookie against the 4 KB limit, each site against Chrome's 180, and the `Cookie` header against common server limits.

### Safety and workflow

- **Undo** for edits, deletes, imports and profile changes. The last 10 are kept, in memory only.
- **Bulk delete** of what's shown, of session cookies, or of unpinned cookies, with a preview first.
- **Fresh visit and Log out presets**: clear a site's cookies and storage (or only the sign-in ones). Both are previewed first and can be undone.
- **Import and export** to a file or the clipboard. One import box detects cookies, storage or a profile.
- **Profiles**: save a site's cookies and storage, then apply them later to switch accounts or restore a test state. You can also compare a profile with the current state, or share it as JSON.
- **Copy formats**: `name=value`, `Cookie:` header, `Set-Cookie`, cURL, fetch, JSON, Playwright, Puppeteer and Netscape `cookies.txt`.
- **Command palette** (`⌘K`) and keyboard shortcuts for everything.
- **Settings**: theme, density, masking values for screen sharing, Activity history size, and the reload prompt.

---

## Install

Crumble isn't on the Chrome Web Store yet. To install it from source:

**Requirements:** Chrome 123 or later, and Node.js 20.19+ or 22.12+ with npm.

```bash
git clone https://github.com/shaileshshivam/crumble.git
cd crumble
npm install
npm run build
```

Then load it in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `dist/` folder.
3. Pin Crumble to the toolbar, then click its icon (or press `Alt+Shift+C`) to open the side panel.

After pulling changes, run `npm run build` again and click the reload icon on Crumble's card in `chrome://extensions`.

---

## Using Crumble

1. Open a website and the panel. Crumble asks for access to that site the first time. Choose **Allow on this site**, or **All sites** to stop being asked.
2. Pick a tab: Cookies, Local, Session or Data.
3. Click a row to see its decoded value, attributes and actions. Press `Esc` to go back.
4. Press `⌘K` (or `Ctrl+K`) for every other action.

Every change shows a toast with **Undo**. Settings, pins and profiles stay on your computer.

---

## Search filters

Plain words match names, values and domains, and all the words must match. Add filters to narrow the list, and put `-` in front of a filter to exclude what it matches.

| Filter                                                  | Matches                                                                                                   |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `site:github.com`                                       | Cookies for that site (suggestions appear as you type)                                                    |
| `name:_ga*` · `value:dark`                              | Name or value; `*` and `?` work as wildcards                                                              |
| `type:jwt`                                              | `jwt`, `json`, `url`, `base64`, `query`, `timestamp`, `uuid`, `number`, `boolean`, `hex`, `text`, `empty` |
| `is:secure` `is:httponly` `is:session` `is:partitioned` | That attribute; or `secure:no` and so on                                                                  |
| `samesite:none`                                         | `strict`, `lax`, `none`, `unset`                                                                          |
| `expires:<1d` · `expires:>30d`                          | Time left (`s`, `m`, `h`, `d`, `w`, `mo`, `y`)                                                            |
| `size:>1kb`                                             | Name plus value size in bytes (`b`, `kb`, `mb`)                                                           |

Quotes keep spaces together: `value:"two words"`. A mistyped filter explains what's wrong and is ignored, so the rest of the search still applies. In Local and Session only `name:`, `value:`, `type:` and `size:` apply. The Data tab uses plain text: names in the overview, keys and values in a store, URLs in a cache.

---

## Keyboard shortcuts

| Key             | Action                                                                             |
| --------------- | ---------------------------------------------------------------------------------- |
| `Alt+Shift+C`   | Open Crumble (change it in `chrome://extensions/shortcuts`)                        |
| `⌘K` / `Ctrl+K` | Command palette                                                                    |
| `/`             | Search                                                                             |
| `↑` `↓` · `↵`   | Move through rows · open                                                           |
| `C`             | Copy the focused row's value (in a value tree: `C` copies the value, `P` the path) |
| `N` · `R`       | New cookie or key · read again                                                     |
| `1` `2` `3` `4` | Cookies · Local · Session · Data                                                   |
| `⌘Z` / `Ctrl+Z` | Undo                                                                               |
| `Esc`           | Back or close                                                                      |

---

## Permissions and privacy

Crumble asks for access to a site only when you use it there. None of its install-time permissions let it read websites.

| Permission                | Why                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `cookies`                 | Read, write and delete cookies on sites you've allowed                                                      |
| `tabs`                    | Know which page the panel is showing (its address)                                                          |
| `scripting`               | Read and edit that page's web storage and watch it while the list is open; read IndexedDB and Cache Storage |
| `storage`                 | Keep pins, profiles and settings; keep undo history in session memory                                       |
| `sidePanel`               | Show the panel                                                                                              |
| `downloads`               | Save exports                                                                                                |
| `<all_urls>` _(optional)_ | Requested from the panel for one site, or for all sites                                                     |

Crumble has no servers, no analytics and no tracking, and makes no network requests. Pins, settings, profiles and locked cookies are stored on your computer. Undo history is kept only until the browser closes. Removing the extension deletes everything it stored. See [PRIVACY.md](PRIVACY.md) for details.

---

## Development

```bash
npm run dev          # Extension dev build with hot reload; load dist/ unpacked
npm run preview:ui   # The real panel in a normal tab, with fake Chrome data
npm run build        # Type-check, production build, package checks
npm run lint         # ESLint, no warnings allowed
npm run format:write # Prettier
npm run store:assets # Chrome Web Store screenshots and promo tile, into store/
npm run package      # Full checks, then the store upload zip: release/crumble-<version>.zip
```

`npm run preview:ui` is the quickest way to work on the interface. It runs the real panel against in-memory Chrome APIs, with sample cookies, storage, a 1,234-record IndexedDB store and cached responses.

To pin the panel to one tab (useful next to a page in a full window), open `chrome-extension://<id>/index.html?tab=<tabId>`.

---

## Testing

```bash
npm test               # Unit, service, controller and panel tests (Vitest)
npm run test:coverage  # The same, with a coverage floor
npm run test:e2e       # Build, load into Chromium and drive it on a real local site (Playwright)
npm run quality        # Lint, format check, tests with coverage, build and package checks
```

`test:e2e` needs Playwright's Chromium once: `npx playwright install chromium`. It loads `dist/` as an unpacked extension and serves a local site that sets real cookies and storage. Then it checks every operation:

- listing, JWT decoding, adding and editing (including Unicode, empty and over-4 KB values), renaming, and delete with undo
- live updates, locks, presets, search and recording
- copy formats, web storage with import and export, profiles and keyboard shortcuts
- partitioned cookies, and IndexedDB and Cache Storage
- every empty state, on a page that keeps nothing

An adversarial suite feeds the panel hostile data and races, and checks that it shows everything as text, stays responsive and never throws:

- markup in names and values, JWTs with impossible dates, and keys that are empty, `__proto__`, right-to-left, multi-line or combining-character noise;
- a localStorage value nested 3,000 deep, one with 4,000 keys, broken JSON and a 1 MB value;
- IndexedDB keys of every type (1 and "1" side by side, dates, arrays, binary), BigInt, sparse arrays, Maps with mixed keys, shared and circular references, invalid dates, and a database deleted while open;
- searching 25,000 records past the per-reading limit, wildcard searches over a 176 KB value, malformed filters, repeated **Load more** clicks, and leaving the site from inside a store.

Deeply nested values draw 100 levels as a tree and show the rest as text. If any part of the panel still fails to draw, it shows the value as stored, or a reload button, instead of a blank panel.

Two runs check performance against time limits:

- 3,000 cookies over 150 sites and 1,000 storage keys, checking opening, searching, typing and bursts of changes;
- a 3,000-record IndexedDB store holding a 2 MB record, checking listing, searching every key and value, and opening the large record.

One run uses the package exactly as shipped, with no site access yet. The others grant access in advance, because automation can't click Chrome's permission prompt.

The build also fails if the package breaks a Chrome Web Store or Manifest V3 rule: wrong icon sizes, source maps, remote code, `eval`, inline scripts, or install-time access to all sites.

---

## Project structure

```
├── app/                    # Pure cookie and profile logic (JavaScript with JSDoc, type-checked)
├── src/
│   ├── background.ts       # Service worker: opens the side panel
│   ├── core/store.ts       # Small external store with memoized selectors
│   ├── services/           # Chrome API wrappers: cookies, page storage, site data,
│   │                       # storage watching, persistence, tabs, permissions
│   ├── state/              # App state, selectors and the controller (every action)
│   ├── lib/                # Value decoder, value tree, JSON highlighting, cookie formats
│   ├── components/value/   # Value viewer, tree, copy button, icons
│   ├── ui/                 # Panel: header, lists, details, editors, dialogs,
│   │                       # command palette, Data tab, panel.css
│   └── test/fakes.ts       # In-memory Chrome APIs for tests and the preview
├── dev/preview.html        # The panel with fake data (npm run preview:ui)
├── e2e/                    # Playwright tests against the built extension
├── scripts/                # Package validator, icon renderer
├── design-system/          # Graphite design tokens
├── docs/ROADMAP.md         # What was built, milestone by milestone
├── manifest.json
├── CHROMEWEBSTORE.md       # Store listing, permission reasons, privacy answers
└── PRIVACY.md
```

---

## Design system

Crumble uses **Graphite**: tinted cool neutrals, ink for primary actions, and one iris accent for the brand mark, pins, links and focus.

- Colours are OKLCH, and each token is a single `light-dark()` pair, so both themes come from one definition.
- Shadows are layered and tinted. Status colours are used only to carry meaning.
- A test converts every text and background pair to sRGB and checks WCAG AA contrast in both themes. Another test fails the build if a component uses a raw colour instead of a token.
- Type is Geist and Geist Mono, bundled with the extension.
- Motion is short, and turns off when the system asks for reduced motion.

Tokens live in `design-system/graphite.css`.

---

Built with React 19, TypeScript, Vite and CRXJS.

## Licence

[MIT](LICENSE) © 2026 Shailesh Shivam
