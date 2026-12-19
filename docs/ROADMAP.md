# Crumble roadmap

Sixteen milestones, built in order. Each one is shippable on its own and ends with:

- unit and component tests for new logic and UI;
- an end-to-end check in real Chromium (`npm run test:e2e`) when it touches Chrome APIs;
- a visual check in light and dark (`npm run preview:ui`);
- `npm run quality` passing, then one commit.

**Ground rules for every milestone**

- No new permissions unless the milestone says so and it's agreed first.
- Nothing leaves the device (see `PRIVACY.md`).
- Every destructive action is undoable and says what it will touch before it does.
- Warnings state facts the browser enforces, never guesses.
- Graphite tokens only; contrast is tested.

Status: ⬜ not started · 🟡 in progress · ✅ done

---

## Phase A: see and understand

### M1. Group All sites by site ✅

All sites mode becomes a list of sites, each with its cookies.

- Group by registrable domain (`api.github.com`, `.github.com` → **github.com**); rows show a faint subdomain prefix only when it differs.
- Sticky site headers: letter tile, site, count (`3 of 12` while filtering), warning count, "This tab" label, ⋯ menu (copy as JSON, export, delete this site), collapse chevron.
- Order: current site first, then A–Z or most cookies.
- Search and filters apply to cookies first; empty sites hide; all groups open while searching; manual collapse is remembered otherwise.
- More than 15 sites: everything except the current site starts collapsed. Summary line: `84 sites · 1,240 cookies`.
- Bulk delete confirmation breaks the count down by site.
- Keyboard: ↑↓ through headers and rows; ←/→ collapse/expand a header.
- With only some sites allowed, say so: "Showing 2 sites you've allowed".
- "Group by site" switch (on by default) and sort choice, both persisted.

Done when: grouping, filtering, search, collapse, per-site actions and keyboard all work on 100+ sites without jank.

Shipped notes: subdomains show under the expiry (not as a name prefix) so long cookie names stay readable; "All sites" uses a globe badge; collapse state is per panel session, grouping and sort are persisted.

### M2. Reload to apply ✅

After edits, deletes, imports, profile switches and undo, the toast offers **Reload page** (cookie changes reach the page on its next request). Uses `chrome.tabs.reload`; no new permission.

Done when: every mutating action offers it once (not stacked), and it reloads the inspected tab, not the active one, when pinned with `?tab=`.

### M3. Change timeline ✅

A live log of cookie changes while the panel is open: added, changed (old → new value diff), removed, with Chrome's cause (`explicit`, `expired`, `expired_overwrite`, `evicted`, `overwrite` folded into "changed"). Filter by current site or all; clear; copy as JSON. Kept in memory, capped (e.g. 500 entries).

Done when: logging in on a test site shows each cookie the server set, in order, with causes.

Shipped: **Activity** (clock button in the header, with a dot for unseen changes; also in ⋯ and ⌘K). Entries are Added, Changed (which fields, old → new value), Removed, Expired and Evicted. Each is tagged "by Crumble" when Crumble made it. Re-sets with nothing different are skipped. You can filter to this site or all sites, Copy JSON, and Clear. A name opens the cookie. Values follow masking. The log stays in memory, capped at 500 entries.

### M4. Record and compare ✅

**Record** takes a snapshot of cookies and the current page's storage; **Stop** shows the diff: added, removed, changed (value and attributes), for cookies, localStorage and sessionStorage. Save a recording as a profile; restore the "before" state (undoable).

Done when: record → log in → stop shows exactly what login changed.

Shipped: **Record changes** (in ⋯ and ⌘K) snapshots all readable cookies plus the page's localStorage and sessionStorage, and shows a red recording bar with a timer, Stop and Cancel. Stop opens **What changed**:

- Added, changed (which fields, old → new) and removed items for cookies and both storage areas.
- Filter to this site or all sites.
- Storage is compared only when the tab stayed on the same origin; otherwise the sheet says so.
- **Copy JSON**, **Save as profile…**, and **Restore start…** (confirm; undoable as one step, covering cookies and storage together).
- **Last recording…** in ⌘K reopens it.
- In memory only.

### M5. Will this cookie be sent? ✅

For a URL (default: current page) and request kind (same-site navigation, cross-site navigation, cross-site subresource), list cookies that are sent and those that aren't, each with the browser rule that excludes it: domain, path, Secure on http, SameSite, partition, expired. Pure function over the cookie list; no network.

Done when: matches Chrome's own `cookies.getAll({ url })` for the sent set on the e2e site, and every exclusion names its rule.

Shipped: **Will it be sent?…** (in ⋯ and ⌘K, and from a cookie's new **This page** line).

- Takes a request URL (defaults to the page) and a request type: same site, a link from another site, or embedded on another site (with the embedding page).
- Lists sent cookies in header order, with the `Cookie:` header (masked when values are masked) and **Copy header**.
- Lists the site's cookies that aren't sent, each naming its rule: expired, domain, host-only, path, Secure over http (localhost counts as secure), SameSite Strict/Lax (no SameSite means Lax), partition.
- Unpartitioned cookies on cross-site embeds are tagged "third-party", because they go only if the browser allows third-party cookies, which Crumble can't read.
- The e2e test checks the sent set against Chrome's `cookies.getAll({ url })` for three URLs.

### M6. Size and limits ✅

Size per cookie (name + value bytes), per site, and the `Cookie` header for the current page. Facts only: over 4096 bytes per cookie (browser drops it), more than 180 cookies on a domain (browser evicts the oldest), header approaching common server limits (shown as information, with the size).

Done when: sizes match the bytes in the header Chrome sends on the e2e site.

Shipped: **Size and limits…** (in ⋯ and ⌘K, and from a cookie's **Size** line, which now reads "N B of 4.0 KB limit").

- **This page:** the `Cookie` header's bytes and cookie count, against 8,192 bytes, the common one-header limit in nginx and Apache. Labelled as information.
- **Largest cookies:** each with its share of the 4,096-byte limit.
- **Sites:** bytes and "N of 180 cookies", with the largest cookie.
- Browser limits are stated as facts. Chrome refuses over-limit cookies when they're set, so the useful fact is how close each cookie is.
- The e2e test checks the header byte count against the header Chrome actually sends, including a multi-byte value.

---

## Phase B: work faster

### M7. Formats developers use ✅

Export and import: Playwright `storageState` (cookies + localStorage per origin), Netscape `cookies.txt`, Puppeteer cookie JSON. Copy as `fetch()` beside cURL. Auto-detect on import.

Done when: a Playwright test can load an exported state and is logged in on the e2e site; `curl -b cookies.txt` sends the same cookies.

Shipped: **Export N cookies…** (⋯, ⌘K, and each site's menu in grouped view) opens a format picker with **Copy** and **Save file…**:

- **Crumble JSON**.
- **Playwright storageState**, with this page's localStorage in site mode.
- **cookies.txt**, with `#HttpOnly_` lines, saved as `.txt`.
- **Puppeteer**.

**Import** auto-detects all four. Playwright localStorage is written to the open page when the origin matches; other origins are named in the notice. One undo covers cookies and storage. **Copy as fetch** sits in the cookie's Copy as row and in Will it be sent?.

e2e checks:

- A fresh Playwright browser with the exported state sends exactly the cookies Chrome sends and has the localStorage.
- `curl -b cookies.txt` sends the same cookies.

### M8. Quick toggles for flags ✅

Pinned cookies or storage keys whose value is boolean-like (`true/false`, `1/0`, `on/off`, `yes/no`) show as switches in a strip above the list. Flipping writes the matching opposite form, optionally reloads.

Done when: toggling a localStorage flag updates the page and survives reopening the panel.

Shipped: pinned cookies and storage keys with on/off values appear as switches in a **Toggles** strip above the list.

- Recognised pairs: true/false, 1/0, on/off, yes/no, enabled/disabled. Flipping keeps the spelling (TRUE → FALSE, Yes → No).
- A flip stays in the list, without opening the cookie. It's undoable and offers Reload page.
- Any on/off cookie or key also gets an **On/off** switch in its detail, with a hint to pin it.
- New `--g-knob` token keeps the knob light in both themes.
- The e2e test flips the test site's `flag` localStorage key and undoes it in the page.

### M9. Lock a value ✅

Lock a cookie at its current value. While the panel is open, if the site changes or removes it, Crumble restores it and logs it in the timeline. Clear "Locked" marker; unlock from the row or detail. Locks are per cookie identity and persisted, but only enforced while the panel is open (stated in the UI).

Done when: a page script overwriting a locked cookie is reverted within one change event, without loops.

Shipped: a **Lock** button in the cookie detail locks it at its current value. The row shows a **Locked** tag, and the detail has a Lock line with Unlock.

- If the site changes or removes a locked cookie, Crumble writes it back. A toast appears once per burst, and Activity shows both the site's change and "restored by lock".
- **No fighting:** if the site changes it more than 5 times in 10 seconds, the lock ends, with a notice.
- **Crumble's own changes move the lock first:** edits and toggles move it to the new value, undo moves it back, and deleting in Crumble ends it.
- **While closed:** locks are saved and checked again when the panel opens, so changes made while it was closed are restored, with a notice. Expired locks end.
- PRIVACY.md lists locked values as stored on the device.
- The e2e test checks that a page overwrite is reverted and settles at exactly two Activity entries.

### M10. Reset presets ✅

"Fresh visit" (this site's cookies + local + session storage) and "Log out" (session cookies only; no name-based guessing). Preview lists what will go; one undo restores everything.

Shipped: **Fresh visit on site…** and **Log out of site…** in ⋯ and ⌘K. Each opens a preview listing every cookie and storage key it will clear, with a **Keep pinned items** option.

- **Fresh visit:** the site's cookies, cookies embeds keep partitioned under it, and the page's localStorage and sessionStorage.
- **Log out:** the site's session cookies only, chosen by attribute (no expiry). Remember-me cookies with an expiry stay.
- Locks on cleared cookies end first.
- One undo restores everything, including both storage areas, and the toast offers Reload page.
- The e2e test checks both presets on the test site, and that after a fresh visit the page sends no cookies.

### M11. Power search ✅

Query syntax with chips: `site:`, `name:`, `value:`, `secure:yes|no`, `httponly`, `session`, `partitioned`, `type:jwt|json|url|base64`, `expires:<1d`, `size:>1kb`. Plain words still search names, values and domains. Typing `site:` suggests sites.

Done when: every operator has tests, and invalid queries explain themselves instead of matching nothing.

Shipped: one parser (src/state/query.ts) feeds the cookie and storage lists. Every filter in the spec works, plus `samesite:`, `is:…`, `-` to exclude, `*`/`?` wildcards and quoted phrases.

- **Chips:** each filter shows as a chip under the search box, with × to remove it. Excluded filters are struck through.
- **Suggestions:** typing `site:` suggests sites from the cookie jar.
- **Mistakes explain themselves:** unknown filters suggest the nearest one ("Did you mean name:?"), and bad values list the valid ones. The bad token is ignored, so the rest still filters. A filter still being typed raises no error.
- **Storage:** in Local and Session, cookie-only filters are dimmed with a note saying so.
- README has a filter reference.
- Tests: unit tests for every operator and error, panel chip, typo and suggestion tests, and an e2e run on the test site.

### M12. Smarter editing ✅

Editor gains: formatted JSON editing with validation; one-click URL and Base64 encode/decode; expiry presets (+1h, +1d, +30d, session); JWT payload editing, re-encoded and clearly labelled as unsigned or keeping the original (now invalid) signature, for testing.

Shipped: in the cookie and storage editors:

- **JSON:** values that look like JSON are checked as you type, with the line and column of the problem. Format and Minify work on valid JSON.
- **Transform chips:** URL decode and encode, Base64 decode and encode. Each only appears when it would change the value, and Undo steps back through them.
- **JWT payload:** **Edit JWT payload** opens the claims as formatted JSON. You choose to keep the original signature (stated as no longer matching) or go unsigned (`alg: none`, no signature). The value is then labelled "Edited JWT … For testing." Nothing is ever signed.
- **Expiry presets:** In 1 hour, In 1 day and In 30 days; "When browser closes" covers session.
- Helpers are in src/lib/value-transforms.ts, with unit tests.
- The e2e test edits the HttpOnly JWT on the test site with a 1-hour preset, and checks that the page's next request carries the new claims.

---

## Phase C: polish and reach

### M13. Settings ✅

A settings sheet: theme, mask by default, density (comfortable/compact), group by site, sort, timeline size, reload prompt on/off. Everything that was a hidden toggle lives here too.

Shipped: **Settings…** in ⋯ and ⌘K opens a sheet:

- **Appearance:** theme (System, Light, Dark), density (Comfortable, or Compact with one line per row) and mask values.
- **All sites view:** group by site and sort order.
- **Behaviour:** offer to reload the page, and how many entries Activity keeps (100, 500 or 2,000; a smaller size trims right away).
- The existing header and toolbar toggles stay and use the same settings.
- Settings are saved on the device and shared by every panel. Unknown stored values fall back to defaults.
- The e2e test checks that compact density and reload-prompt off persist into a new panel, and that a saved edit then offers no reload.

### M14. Live storage updates ✅

Local and session storage refresh when the page changes them. Uses a small listener registered only on sites the user has allowed (`scripting.registerContentScripts`, no new permission), removed when access is withdrawn.

Shipped, with a narrower design than planned: no `registerContentScripts`. A watcher is injected only into the inspected tab's top frame, only while its Local or Session list is open, using the same on-demand access as storage reads.

- **Why the change:** it keeps the rule that nothing runs on pages the panel isn't showing, and there's nothing to register or unregister when access changes.
- **How it works:** the watcher compares storage once a second (every 5 seconds above 512 KB), and immediately on `storage` events. It sends only "this area changed" over a port, and the panel re-reads the storage itself.
- **Ports:** ports from other tabs or subframes are refused.
- **Stopping:** the watcher stops when the panel closes, switches tab or returns to Cookies. After a navigation the panel refreshes and injects a new watcher.
- **List updates:** the list refreshes quietly, coalescing bursts, and changed rows flash like cookie rows.
- PRIVACY.md and CHROMEWEBSTORE.md describe the watcher.
- The e2e test checks that a page script's add and remove appear without reloading, and that both areas still update after the page navigates.

### M15. IndexedDB and Cache Storage (read-only) ✅

New scopes listing databases, object stores and records (paged), and caches with their request URLs. Read-only first; values decoded with the existing viewer.

First shipped as a **Site data** sheet behind ⋯, which was hard to find. It is now the fourth tab, **Data** (key `4`): a switch beside the site name picks IndexedDB (the default) or Cache Storage, so each list fits without scrolling past the other; a store's records or a cache's requests in the main list; a record or response in a detail sheet. Editing, import and All sites don't apply there, and the footer offers **Read again** instead of Add.

- **Large data:** list rows carry a 160-character preview and the value's size; the whole record is read only when opened. Records load 50 at a time and requests 100 at a time, with Load more.
- **Search:** names in the overview; keys and values inside a store (read in the page, at most 10,000 records, and said so when it stops early); URLs inside a cache. Moving between levels clears the search.
- **Long text:** keys and URLs wrap at `/`, `.`, `:` and similar, never mid-word; the sheet never scrolls sideways. In the value tree, long strings sit under their key and fold past 600 characters; trees draw 400 rows and JSON 1,500 lines at a time.
- The e2e performance run builds a 3,001-record store with a 2 MB record and times listing, searching and opening it.

- **IndexedDB:** databases with their version, and stores with record count, key path or auto key, and indexes. Records come in pages of 50, and a record opens in the value viewer.
- **Record values:** shown as JSON text. Dates become ISO strings; Blob, File, ArrayBuffer and typed arrays are described by type and size; Map and Set are converted. Values over 256 KB are cut, with a note saying so.
- **Read-only, enforced:** a database is never created or upgraded by reading it (an upgrade is aborted). The e2e test checks the database list afterwards.
- **Cache Storage:** caches with entry counts, then requests in pages of 100. A request opens to its status, headers and text body, up to 256 KB, in the value viewer. Non-text and opaque bodies get a note instead.
- **Plain http:** pages without a secure context say that Cache Storage needs https or localhost.
- **Scope:** top frame only, read on demand with the existing access.
- The dev preview has sample data.
- The e2e test checks 60 real records over two pages, Date and Blob values, the database list unchanged afterwards, the http message, and a real JSON cache entry and image entry on localhost.

### M16. DevTools panel: dropped

Not needed: the side panel and the `?tab=` pinned view cover it.

## Verification before merging

- **Every operation in a real browser:** e2e/operations.spec.ts adds to the 25 feature tests.
  - adding cookies, with Unicode, quotes and empty values
  - oversize values
  - copy formats
  - storage add, delete, undo and pins
  - storage export and import
  - profiles: save, fresh visit, apply and delete
  - keyboard shortcuts and the palette
  - partitioned cookies
- **Performance:** unit budgets cover 5,000 cookies and 2,000 keys. A browser run with 3,003 cookies over 151 sites and 1,000 keys gave:
  - panel open about 0.2 s
  - All sites about 0.15 s
  - search about 40 ms
  - no main-thread task of 50 ms or more while typing a filter
  - the 1,000-key list about 0.15 s
  - a 500-cookie burst settles in about 0.25 s
- **Fixed during verification:**
  - Editing a partitioned cookie on an http top-level site (localhost) was blocked by validation.
  - Saving one created a second cookie, because Chrome's `hasCrossSiteAncestor` part of the partition key was dropped.
  - Cookies differing only in that flag shared an identity, so one was hidden.
  - Writes for first-party http partitions now use an http URL.
  - Cookies over 4,096 bytes are refused in the form with the byte count, instead of a generic browser error.
  - Long lists render in batches of 200, which load as you scroll or with "Show more". Typing no longer blocks for about 150 ms with thousands of matches.
- The browser suite passed 34 of 34 in three consecutive runs.
