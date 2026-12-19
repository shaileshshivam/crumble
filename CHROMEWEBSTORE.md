# Chrome Web Store Listing — Crumble

> Last Updated: 2026-12-18

## Store Listing

**Extension Name**
Crumble

**Short Description** (124 / 132, matches manifest.json)
Inspect, decode, edit and export cookies and web storage from the side panel. JWT and JSON values are readable and copyable.

**Detailed Description**

```
Crumble shows the cookies, localStorage and sessionStorage of the page you're on, in Chrome's side panel, and lets you read, edit, copy and export them.

READ VALUES, NOT GIBBERISH
JWTs are decoded into header and payload, with readable dates and a warning when a token has expired. JSON, URL-encoded and Base64 values are shown as a tree. Copy any value, key, path or branch with one click.

EDIT SAFELY
Create, edit, rename and delete cookies and storage keys. The editor checks what browsers would reject, such as SameSite=None without Secure or invalid __Host- cookies. Every delete can be undone.

STAY ON TOP OF CHANGES
The list updates live as the page sets and removes cookies, and highlights what changed. Filter by session, secure, HttpOnly, third-party or policy issues, and pin the ones you watch.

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
View, decode and edit the cookies and web storage of the current website in the side panel.

**Primary Language**
English

## Graphics & Assets

| Asset            | Dimensions  | Status         | Filename                                          |
| ---------------- | ----------- | -------------- | ------------------------------------------------- |
| Store Icon       | 128×128 PNG | ✅ Ready       | `icons/icon128.png` (regenerate: `npm run icons`) |
| Screenshot 1     | 1280×800    | ⬜ Not created |                                                   |
| Screenshot 2     | 1280×800    | ⬜ Not created |                                                   |
| Screenshot 3     | 1280×800    | ⬜ Not created |                                                   |
| Small Promo Tile | 440×280     | ⬜ Not created |                                                   |

### Screenshot Notes

1. A site next to the open panel: cookie list with type badges, one row highlighted as just changed.
2. A JWT cookie open: decoded payload tree, expiry banner, "Copy as" menu.
3. The cookie editor with a validation message (e.g. SameSite=None needs Secure).
4. Profiles dialog comparing a saved profile with the current site.

Use a test site you own (e.g. the e2e test site) so no real accounts or third-party brands appear.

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

**Privacy Policy URL**: ⬜ to publish. Draft: [`PRIVACY.md`](PRIVACY.md) (can be served from the GitHub repository or GitHub Pages).

## Distribution

**Visibility**: to decide (Public / Unlisted)
**Regions**: All regions

## Developer Info

**Publisher Name**: ⬜
**Contact Email**: ⬜ (shown publicly; must be monitored)
**Support URL**: https://github.com/shaileshshivam/crumble/issues
**Homepage URL**: https://github.com/shaileshshivam/crumble

## Version History

| Version | Date       | Changes                                                                                                                                                                                                                             | Status |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1.0.0   | 2026-12-18 | Rebuilt side panel (Graphite design); JWT/JSON/encoded value decoding with copy; per-site access instead of install-time access to all sites; undo for every delete; profiles with compare; keyboard shortcuts and command palette. | Draft  |

Bump `version` in `manifest.json` above any version already published before uploading.

## Review Notes

### Known Issues / Limitations

- Existing users who granted all-sites access at install are expected to keep it after updating (not yet verified with a real Web Store update); new installs start with none and grant per site.
- "Allow on this site" covers the registrable domain (e.g. `*.example.co.uk`) using a built-in list of common two-part suffixes, not the full Public Suffix List.
- Chrome's own pages (chrome://, the Web Store) can't be inspected; the panel says so.

### Pre-submission checks (automated)

- `npm run quality`: lint (type-aware, zero warnings), unit tests with coverage floor, type-check, build, package validation (MV3 rules, icon sizes, no source maps, no remote code, no eval or inline script).
- `npm run test:e2e`: loads the built extension into Chromium and exercises it against a local site with real cookies and storage.

### Rejection History

None.
