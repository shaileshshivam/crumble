# Crumble privacy policy

_Last updated: 18 December 2026_

Crumble is a browser extension for viewing and editing the cookies, localStorage and sessionStorage of websites, in Chrome's side panel.

## What Crumble accesses

- **Cookies, web storage, IndexedDB and Cache Storage** of a website (the last two read-only, when you open the Data tab), only after you allow Crumble on that site (or on all sites). You can withdraw access at any time from Chrome's extension settings.
- **The address of the active tab**, to know which site's data to show.
- **While a Local or Session list is open**, a small check runs in that one page to notice when the page changes its storage. It only tells the panel _that_ something changed, and stops when you close the panel, switch tabs or go back to cookies.

## What Crumble stores

On your computer only:

- your pins, display settings and the profiles you save (a profile contains the cookie and storage values you chose to save);
- cookies you lock (the locked version, including its value, so Crumble can put it back);
- a short undo history, kept only until the browser closes.

You can delete profiles and unlock cookies in the panel. Removing the extension deletes everything it stored.

## What Crumble shares

Nothing. Crumble has no servers, makes no network requests, and contains no analytics, advertising or tracking. Your data is never sold, transferred or used for any purpose other than showing and editing it for you.

Exports you create are saved as files where you choose, and are yours to handle.

## Contact

Questions or concerns: open an issue at https://github.com/shaileshshivam/crumble/issues.
