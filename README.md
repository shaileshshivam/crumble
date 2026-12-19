# 🍪 Crumble

> Inspect, edit, export, and manage cookies, localStorage and sessionStorage from the Chrome side panel, and read IndexedDB and Cache Storage.

A Chrome extension that puts complete browser storage management at your fingertips — without ever leaving the page you're working on.

---

## ✨ Features

### Read any value

- **Decodes what cookies actually hold**: JWT (header, payload, expiry, unverified-signature note), JSON, form-encoded pairs, and values wrapped in URL encoding, base64/base64url, quotes, Express `j:`/`s:` or Rails `--digest` signing
- **Tree, highlighted JSON and raw views**, with readable dates for `exp`/`iat`/`nbf` and timestamps found inside ids
- **Copy anything**: every row, any subtree, a key, a `"key": value` entry, or its JSONPath / jq / JS path. A cookie copies as `name=value`, a `Cookie:` header, `Set-Cookie`, cURL or JSON

### Cookies

- **This site or all sites**, following browser rules for host-only, domain and partitioned (CHIPS) cookies, plus the right cookie store in incognito. All sites groups cookies under one heading per site, with per-site actions
- **Live**: changes made by the page appear immediately and briefly highlight; a **Reload page** prompt appears after changes the open page hasn't seen
- **Power search**: `site:`, `name:`, `type:jwt`, `is:secure`, `expires:<1d`, `size:>1kb` and more ([filters](#-search-filters)), plus quick filters with counts
- **Smarter editing** with validation that catches what browsers silently reject (`__Host-`/`__Secure-` prefixes, `SameSite=None` or partitioned without Secure, past expiry, over 4 KB). JSON is checked as you type; values can be URL- or Base64-encoded and decoded in place; a JWT's payload is editable; expiry presets
- **Quick toggles** for on/off values (`true`/`false`, `1`/`0`, `yes`/`no`) right in the list
- **Lock a value**: if the site changes a locked cookie, Crumble puts it back
- **Plain-language warnings** that state facts only (missing Secure on an https site, unset SameSite)

### Understand what's happening

- **Activity**: a timeline of cookies set, changed and removed, by the site or by Crumble
- **Record and compare**: record a sign-in or checkout, then see exactly what changed and restore any step
- **Will it be sent?**: for any URL and context (same site, a link from another site, embedded), which cookies go with the request and why the others don't
- **Size and limits**: each cookie against the 4 KB limit, each site against Chrome's 180, and the `Cookie` header against common server limits

### Web storage

- localStorage and sessionStorage for the page, including embedded frames, with add, edit, delete, pins, import and export
- **Live while open**: changes made by the page show up within a second (only in the tab you're inspecting, only while the panel is open)
- **IndexedDB and Cache Storage**, read-only: databases, object stores and records; caches, requests and responses. Reading never creates or upgrades a database

### Safety and workflow

- **Undo** for edits, deletes, imports and profile changes (last 10, kept in memory only)
- **Bulk delete** of what's shown, session cookies or unpinned cookies, with a preview
- **Fresh visit and Log out presets**: clear a site's cookies and storage (or just the sign-in ones), previewed first and undoable
- **Import/export** to a file or the clipboard; one import box detects cookies, storage or a profile
- **Profiles**: save a site's cookies and storage, apply them later to switch accounts or restore a test state, compare with now, share as JSON
- **Copy formats**: `name=value`, `Cookie:` header, `Set-Cookie`, cURL, fetch, JSON, Playwright, Puppeteer and Netscape `cookies.txt`
- **Command palette** (`⌘K`) and keyboard shortcuts for everything
- **Settings**: theme, density, value masking for screen sharing, Activity history size, and the reload prompt

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** ≥ 18
- **npm** ≥ 9
- **Google Chrome**

### Installation

```bash
git clone https://github.com/shaileshshivam/crumble.git
cd crumble
npm install
```

### Development

```bash
npm run dev          # extension dev build (load dist/ unpacked)
npm run preview:ui   # panel in a normal tab with fake data
```

### Build

```bash
npm run build
```

### Load in Chrome

1. Run `npm run build`
2. Open `chrome://extensions`
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** → select the `dist/` folder
5. Pin the extension to your toolbar
6. Click the icon to open the side panel

---

## 📁 Project Structure

```
├── app/                 # Pure cookie/profile logic (JS + JSDoc, type-checked)
├── src/
│   ├── core/store.ts    # Tiny external store + memoized selectors
│   ├── services/        # Chrome API wrappers: cookies, page storage
│   │                    # (scripting), persistence, tabs, permissions
│   ├── state/           # AppState, selectors, controller (every action)
│   ├── lib/             # Value decoder, value tree, JSON highlighting
│   ├── components/value # Value viewer, tree, copy button, icons
│   ├── ui/              # Panel: header, lists, detail, editors,
│   │                    # dialogs, command palette, panel.css
│   ├── test/fakes.ts    # In-memory Chrome APIs for tests and preview
│   └── background.ts    # Opens the side panel
├── dev/preview.html     # The real panel with fake data (npm run preview:ui)
├── e2e/                 # Playwright tests against the built extension
├── scripts/             # Package validator, icon renderer
├── design-system/graphite.css   # Design tokens
├── manifest.json
├── CHROMEWEBSTORE.md    # Store listing, permission reasons, privacy answers
└── PRIVACY.md
```

---

## 🎨 Design System: Graphite

Tinted cool neutrals, ink for primary actions and one iris accent for the brand mark, pins, links and focus. Colours are OKLCH, each token is a single `light-dark()` pair, and shadows are layered and tinted. Status colours carry meaning only. A test converts every text pair to sRGB and checks WCAG AA in both themes. Type: Geist and Geist Mono, bundled locally. Tokens live in `design-system/graphite.css`.

---

## 🧪 Testing

```bash
npm test               # Unit, service, controller and panel tests
npm run test:coverage  # Same, with a coverage floor
npm run test:e2e       # Build, load into Chromium, drive it on a real local site
npm run preview:ui     # The panel in a normal tab with fake Chrome data
npm run quality        # Lint + test + type-check + build + package checks
```

`test:e2e` needs Playwright's Chromium once: `npx playwright install chromium`. It loads `dist/` as an unpacked extension, serves a local site that sets real cookies and storage, and checks every operation: listing, JWT decoding, adding and editing (including Unicode, empty and over-4 KB values), renaming, delete with undo, live updates, locks, presets, search, recording, copy formats, web storage with import and export, profiles, keyboard shortcuts, partitioned cookies, IndexedDB and Cache Storage. A large-profile run (3,000 cookies over 150 sites, 1,000 storage keys) checks that opening, searching, typing and bursts of changes stay fast; long lists render 200 rows at a time. One run uses the package exactly as shipped (no site access yet); the rest pre-grant access, since automation can't click Chrome's permission prompt.

The build fails if the package breaks a Web Store or Manifest V3 rule: wrong icon sizes, source maps, remote code, `eval`, inline scripts, or install-time access to all sites.

For the panel pinned to one tab (handy next to a page in a full window): open `chrome-extension://<id>/index.html?tab=<tabId>`.

---

## 🔎 Search filters

Plain words match names, values and domains (all words must match). Add filters, and put `-` in front of one to exclude what it matches.

| Filter                                                  | Matches                                                                                                   |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `site:github.com`                                       | cookies for that site (suggestions appear as you type)                                                    |
| `name:_ga*` · `value:dark`                              | name or value; `*` and `?` work as wildcards                                                              |
| `type:jwt`                                              | `jwt`, `json`, `url`, `base64`, `query`, `timestamp`, `uuid`, `number`, `boolean`, `hex`, `text`, `empty` |
| `is:secure` `is:httponly` `is:session` `is:partitioned` | that attribute; or `secure:no` etc.                                                                       |
| `samesite:none`                                         | `strict`, `lax`, `none`, `unset`                                                                          |
| `expires:<1d` · `expires:>30d`                          | time left (`s`, `m`, `h`, `d`, `w`, `mo`, `y`)                                                            |
| `size:>1kb`                                             | name plus value size in bytes (`b`, `kb`, `mb`)                                                           |

Quotes keep spaces: `value:"two words"`. A mistyped filter says what's wrong and is ignored, so the rest of the search still applies. In Local and Session, only `name:`, `value:`, `type:` and `size:` apply.

---

## ⌨️ Shortcuts

| Key             | Action                                                                |
| --------------- | --------------------------------------------------------------------- |
| `Alt+Shift+C`   | Open Crumble (change in `chrome://extensions/shortcuts`)              |
| `⌘K` / `Ctrl+K` | Command palette                                                       |
| `/`             | Search                                                                |
| `↑` `↓` · `↵`   | Move through rows · open                                              |
| `C`             | Copy the focused row's value (in the value tree: `C` value, `P` path) |
| `N` · `R`       | New cookie or key · reload                                            |
| `1` `2` `3`     | Cookies · Local · Session                                             |
| `⌘Z` / `Ctrl+Z` | Undo                                                                  |
| `Esc`           | Back / close                                                          |

---

## 🔐 Permissions

Crumble asks for site access only when you use it on a site. Install-time permissions don't include reading websites.

| Permission                | Reason                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| `cookies`                 | Read, write and delete cookies (for sites you've allowed)                                    |
| `tabs`                    | Know which page the panel is for (its address)                                               |
| `scripting`               | Read and edit that page's web storage, watch it while open, read IndexedDB and Cache Storage |
| `storage`                 | Keep pins, profiles and settings; undo history in session memory                             |
| `sidePanel`               | Show the panel                                                                               |
| `downloads`               | Save exports                                                                                 |
| `<all_urls>` _(optional)_ | Requested per site, or for all sites, from the panel                                         |

---

## 📄 License

MIT

---

**Built with** React 19 · TypeScript · Vite · CRXJS
