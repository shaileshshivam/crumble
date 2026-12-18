import { getCookieIdentityKey } from '../../app/cookie-data.js';
import type { Cookie } from '../services/cookies';
import type { StorageArea, StorageEntry } from '../services/page-storage';
import { changedFields, type ChangedField } from './timeline';

/** Cookies plus the inspected page's Web Storage at one moment. */
export interface Snapshot {
  at: number;
  /** Registrable domain of the tab when taken. */
  site: string;
  tabId: number | null;
  /** Origin the storage was read from, or '' if it couldn't be read. */
  origin: string;
  cookies: Cookie[];
  localStorage: StorageEntry[];
  sessionStorage: StorageEntry[];
}

export interface CookieDiff {
  added: Cookie[];
  removed: Cookie[];
  changed: Array<{ before: Cookie; after: Cookie; fields: ChangedField[] }>;
}

export interface StorageDiff {
  added: StorageEntry[];
  removed: StorageEntry[];
  changed: Array<{ key: string; before: string; after: string }>;
}

export interface RecordingResult {
  before: Snapshot;
  after: Snapshot;
  cookies: CookieDiff;
  /** null when the page moved to another origin, so storage isn't comparable. */
  localStorage: StorageDiff | null;
  sessionStorage: StorageDiff | null;
}

const byName = (a: { name: string; domain: string }, b: { name: string; domain: string }) =>
  a.name.localeCompare(b.name) || a.domain.localeCompare(b.domain);

export function diffCookies(before: Cookie[], after: Cookie[]): CookieDiff {
  const was = new Map(before.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
  const now = new Map(after.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
  const diff: CookieDiff = { added: [], removed: [], changed: [] };
  for (const [key, cookie] of now) {
    const previous = was.get(key);
    if (!previous) diff.added.push(cookie);
    else {
      const fields = changedFields(previous, cookie);
      if (fields.length) diff.changed.push({ before: previous, after: cookie, fields });
    }
  }
  for (const [key, cookie] of was) if (!now.has(key)) diff.removed.push(cookie);
  diff.added.sort(byName);
  diff.removed.sort(byName);
  diff.changed.sort((a, b) => byName(a.after, b.after));
  return diff;
}

export function diffStorage(before: StorageEntry[], after: StorageEntry[]): StorageDiff {
  const was = new Map(before.map((entry) => [entry.key, entry.value]));
  const now = new Map(after.map((entry) => [entry.key, entry.value]));
  const diff: StorageDiff = { added: [], removed: [], changed: [] };
  for (const [key, value] of now) {
    const previous = was.get(key);
    if (previous === undefined) diff.added.push({ key, value });
    else if (previous !== value) diff.changed.push({ key, before: previous, after: value });
  }
  for (const [key, value] of was) if (!now.has(key)) diff.removed.push({ key, value });
  const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
  diff.added.sort(byKey);
  diff.removed.sort(byKey);
  diff.changed.sort(byKey);
  return diff;
}

/** Storage is compared only for the same tab and origin, read both times. */
export function storageComparable(before: Snapshot, after: Snapshot): boolean {
  return Boolean(before.origin) && before.origin === after.origin && before.tabId === after.tabId;
}

export function compareSnapshots(before: Snapshot, after: Snapshot): RecordingResult {
  const comparable = storageComparable(before, after);
  return {
    before,
    after,
    cookies: diffCookies(before.cookies, after.cookies),
    localStorage: comparable ? diffStorage(before.localStorage, after.localStorage) : null,
    sessionStorage: comparable ? diffStorage(before.sessionStorage, after.sessionStorage) : null
  };
}

export function cookieDiffCount(diff: CookieDiff): number {
  return diff.added.length + diff.removed.length + diff.changed.length;
}

export function storageDiffCount(diff: StorageDiff | null): number {
  return diff ? diff.added.length + diff.removed.length + diff.changed.length : 0;
}

export function resultCount(result: RecordingResult): number {
  return (
    cookieDiffCount(result.cookies) +
    storageDiffCount(result.localStorage) +
    storageDiffCount(result.sessionStorage)
  );
}

/** Keeps only cookies of one site (by a site function), for the "this site" view. */
export function filterCookieDiff(diff: CookieDiff, keep: (cookie: Cookie) => boolean): CookieDiff {
  return {
    added: diff.added.filter(keep),
    removed: diff.removed.filter(keep),
    changed: diff.changed.filter((change) => keep(change.after))
  };
}

/** Plain JSON for copying. */
export function recordingToJson(result: RecordingResult, cookies: CookieDiff = result.cookies) {
  const brief = (cookie: Cookie) => ({
    name: cookie.name,
    domain: cookie.domain,
    path: cookie.path,
    value: cookie.value
  });
  const storage = (diff: StorageDiff | null) =>
    diff && {
      added: diff.added,
      removed: diff.removed,
      changed: diff.changed
    };
  return {
    from: new Date(result.before.at).toISOString(),
    to: new Date(result.after.at).toISOString(),
    site: result.before.site,
    cookies: {
      added: cookies.added.map(brief),
      removed: cookies.removed.map(brief),
      changed: cookies.changed.map((change) => ({
        ...brief(change.after),
        previousValue: change.before.value,
        changed: change.fields
      }))
    },
    localStorage: storage(result.localStorage),
    sessionStorage: storage(result.sessionStorage)
  };
}

export const STORAGE_AREAS: StorageArea[] = ['localStorage', 'sessionStorage'];
