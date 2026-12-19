# Chrome Web Store Listing — Crumble

> Last Updated: 2026-12-19

## Store Listing

**Extension Name**
Crumble

**Short Description** (125 / 132, matches manifest.json)
Inspect, decode, edit and export cookies, web storage and site data from the side panel. JWTs and JSON become readable trees.

**Detailed Description**

```
Crumble shows the cookies, localStorage, sessionStorage, IndexedDB and Cache Storage of the page you're on, in Chrome's side panel. Read, decode, edit, copy and export them, and see what changes as you use the site.

READ VALUES, NOT GIBBERISH
JWTs are decoded into header and payload, with readable dates and a warning when a token has expired. JSON, URL-encoded and Base64 values are shown as a tree. Copy any value, key, path or branch with one click.

EDIT SAFELY
Create, edit, rename and delete cookies and storage keys. The editor checks what browsers would reject, such as SameSite=None without Secure or invalid __Host- cookies. Every delete can be undone.

STAY ON TOP OF CHANGES
The list updates live as the page sets and removes cookies, and highlights what changed. Filter by session, secure, HttpOnly, third-party or policy issues, and pin the ones you watch.

SEE WHAT HAPPENS
The Activity timeline lists every cookie the site sets, changes or removes. Record a sign-in or checkout and compare before and after. "Will it be sent?" explains which cookies go with any request, and why the others don't. Sizes are checked against browser and server limits.

SITE DATA, READ-ONLY
Browse IndexedDB databases and stores, and Cache Storage requests and responses. Large stores load in pages and search as you type. Crumble never writes to them.

EXPORT, IMPORT AND PROFILES
Export cookies or storage as JSON, import them back, or copy a cookie as a header, Set-Cookie line or cURL flag. Save a site's cookies and storage as a profile and switch between sessions (for example, two test accounts) in one click.

HOW TO USE
1. Click the Crumble icon (or press Alt+Shift+C) to open the side panel.
2. The first time you use Crumble on a site, choose "Allow on this site".
3. Click any row to see its decoded value. Press ⌘K / Ctrl+K for all actions.

PRIVACY
Crumble has no servers and sends nothing anywhere. It reads a site's data only after you allow that site, and keeps its own settings, pins and profiles on your computer.
```

**Category**
Developer Tools

**Single Purpose**
View, decode and edit the cookies and site storage (web storage, IndexedDB and Cache Storage) of the current website in the side panel.

**Primary Language**
English

## Graphics & Assets

| Asset            | Dimensions  | Status   | Filename                                          |
| ---------------- | ----------- | -------- | ------------------------------------------------- |
| Store Icon       | 128×128 PNG | ✅ Ready | `icons/icon128.png` (regenerate: `npm run icons`) |
| Screenshot 1     | 1280×800    | ✅ Ready | `store/screenshot-1-list.png`                     |
| Screenshot 2     | 1280×800    | ✅ Ready | `store/screenshot-2-jwt.png`                      |
| Screenshot 3     | 1280×800    | ✅ Ready | `store/screenshot-3-edit.png`                     |
| Screenshot 4     | 1280×800    | ✅ Ready | `store/screenshot-4-data.png`                     |
| Small Promo Tile | 440×280     | ✅ Ready | `store/promo-small-440x280.png`                   |

### Screenshot Notes

Made from the real extension on the e2e test site, so no real accounts or third-party brands appear. Regenerate after UI changes with `npm run store:assets` (writes `store/`).

1. The cookie list with type badges, flags and expiry.
2. A JWT cookie open: expiry banner, decoded claims with readable dates, "Copy as".
3. The cookie editor explaining a value the browser would reject.
4. The Data tab: an IndexedDB store's records with previews and sizes.

## Permissions Justification

| Permission   | Type                      | Justification                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cookies`    | permissions               | The core feature: list the current site's cookies, and create, edit, delete, import and export them when the user asks.                                                                                                                                                                                                                                                                                                  |
| `tabs`       | permissions               | To know the address of the active tab, so the panel shows that site's data and updates when the user switches tabs or navigates.                                                                                                                                                                                                                                                                                         |
| `scripting`  | permissions               | To read and change the page's localStorage and sessionStorage when the user opens those tabs or edits a key. Runs only on demand, only on sites the user has allowed. While a storage list is open, a small check in that one page notices storage changes so the list stays current; it stops when the list closes. Also reads (never changes) the page's IndexedDB and Cache Storage when the user opens the Data tab. |
| `storage`    | permissions               | To keep the user's pins, saved profiles and display settings on their computer, and a short undo history for the session.                                                                                                                                                                                                                                                                                                |
| `sidePanel`  | permissions               | The extension's whole interface is a side panel, opened from the toolbar icon.                                                                                                                                                                                                                                                                                                                                           |
| `downloads`  | permissions               | To save exports (cookies, storage, profiles) as JSON files where the user chooses.                                                                                                                                                                                                                                                                                                                                       |
| `<all_urls>` | optional_host_permissions | Not granted at install. Requested at runtime from the panel, per site ("Allow on this site") or, if the user chooses, for all sites. Needed because Chrome only shows an extension the cookies and storage of sites it has access to, and the user may inspect any site.                                                                                                                                                 |

Remote code: none. All code is bundled; the build fails if a remote script, stylesheet or font is referenced (`scripts/validate-extension-build.mjs`).

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No.

Crumble reads cookies and web storage of sites the user has allowed, and shows them only in the panel. Nothing is transmitted off the device: the extension makes no network requests (the shipped bundle contains no `fetch`, XHR, WebSocket or beacon calls) and does not use `chrome.storage.sync`.

Stored on the device only:

- pins, profiles (which can contain cookie and storage values the user chose to save) and settings, in `chrome.storage.local`;
- the last 10 undo snapshots, in `chrome.storage.session` (cleared when the browser closes).

| Data Type                    | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
| ---------------------------- | ---------- | ----------------------- | ------- | -------------------------- |
| Personally identifiable info | No         | No                      |         | No                         |
| Health info                  | No         | No                      |         | No                         |
| Financial info               | No         | No                      |         | No                         |
| Authentication info          | No ¹       | No                      |         | No                         |
| Personal communications      | No         | No                      |         | No                         |
| Location                     | No         | No                      |         | No                         |
| Web history                  | No         | No                      |         | No                         |
| User activity                | No         | No                      |         | No                         |
| Website content              | No ¹       | No                      |         | No                         |

¹ Cookies (which may include session tokens) and web storage are displayed locally and saved only when the user saves a profile. They never leave the device. If the reviewer's form treats local handling as "collection", declare Authentication info and Website content as handled locally, not transmitted, not shared.

### Data Use Certification

- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL**: https://github.com/shaileshshivam/crumble/blob/main/PRIVACY.md (live once the release branch is merged into `main`).

## Distribution

**Visibility**: to decide (Public / Unlisted)
**Regions**: All regions

## Developer Info

**Publisher Name**: ⬜
**Contact Email**: ⬜ (shown publicly; must be monitored)
**Support URL**: https://github.com/shaileshshivam/crumble/issues
**Homepage URL**: https://github.com/shaileshshivam/crumble

## Version History

| Version | Date       | Changes                                                                                                                                                                                                                                                                                                                             | Status |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1.0.0   | 2026-12-19 | Rebuilt side panel (Graphite design); JWT/JSON/encoded value decoding with copy; per-site access instead of install-time access to all sites; undo for every delete; profiles with compare; activity, recording and "Will it be sent?"; read-only Data tab for IndexedDB and Cache Storage; keyboard shortcuts and command palette. | Draft  |

Bump `version` in `manifest.json` above any version already published before uploading.

To make the upload, run `npm run package`. It runs every check, then writes `release/crumble-<version>.zip` with `manifest.json` at its root.

## Review Notes

### Known Issues / Limitations

- Existing users who granted all-sites access at install are expected to keep it after updating (not yet verified with a real Web Store update); new installs start with none and grant per site.
- "Allow on this site" covers the registrable domain (e.g. `*.example.co.uk`, or `alice.github.io` on its own), from the Public Suffix List bundled with the extension.
- Chrome's own pages (chrome://, the Web Store) can't be inspected; the panel says so.

### Pre-submission checks (automated)

- `npm run quality`: lint (type-aware, zero warnings), unit tests with coverage floor, type-check, build, package validation (MV3 rules, icon sizes, no source maps, no remote code, no eval or inline script).
- `npm run test:e2e`: loads the built extension into Chromium and exercises it against a local site with real cookies and storage, including an adversarial suite of hostile data and races.

### Rejection History

None.
