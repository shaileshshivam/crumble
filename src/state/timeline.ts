import { getCookieIdentityKey } from '../../app/cookie-data.js';
import type { Cookie, CookieChange } from '../services/cookies';

/** Kept in memory while the panel is open; oldest entries drop first. */
export const MAX_TIMELINE = 500;

export type TimelineKind = 'added' | 'changed' | 'removed' | 'expired' | 'evicted';

/** A cookie field that differs between two versions of the same cookie. */
export type ChangedField =
  | 'value'
  | 'expires'
  | 'secure'
  | 'httpOnly'
  | 'sameSite'
  | 'session'
  | 'hostOnly';

export interface TimelineEntry {
  id: number;
  /** Epoch ms. */
  at: number;
  kind: TimelineKind;
  /** The cookie after the change (for removals: as it was when removed). */
  cookie: Cookie;
  /** For `changed`: the version it replaced. */
  previous?: Cookie;
  /** For `changed`: what differs. */
  fields?: ChangedField[];
  /** Made by Crumble itself (an edit, import, undo...), not by the site. */
  byCrumble: boolean;
  /** Crumble put a locked cookie back. */
  byLock?: boolean;
}

/** Fields that differ between two versions of a cookie, in display order. */
export function changedFields(before: Cookie, after: Cookie): ChangedField[] {
  const fields: ChangedField[] = [];
  if (before.value !== after.value) fields.push('value');
  if (Boolean(before.session) !== Boolean(after.session)) fields.push('session');
  else if (!after.session && before.expirationDate !== after.expirationDate) {
    // Chrome reports fractional seconds; ignore sub-second jitter.
    if (Math.abs((before.expirationDate ?? 0) - (after.expirationDate ?? 0)) >= 1) {
      fields.push('expires');
    }
  }
  if (before.secure !== after.secure) fields.push('secure');
  if (before.httpOnly !== after.httpOnly) fields.push('httpOnly');
  if ((before.sameSite ?? '') !== (after.sameSite ?? '')) fields.push('sameSite');
  if (before.hostOnly !== after.hostOnly) fields.push('hostOnly');
  return fields;
}

function removalKind(cause: string): TimelineKind {
  if (cause === 'expired' || cause === 'expired_overwrite') return 'expired';
  if (cause === 'evicted') return 'evicted';
  return 'removed';
}

/**
 * Turns a batch of cookie changes into timeline entries. `before` holds the
 * cookies as they were before this batch, so an addition of a known cookie
 * becomes `changed` with a diff. Re-setting a cookie with nothing different
 * (sites often do this on every load) adds no entry.
 */
export function timelineEntries(
  changes: CookieChange[],
  before: Map<string, Cookie>,
  at: number,
  firstId: number,
  isOwnWrite: (key: string) => boolean
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  const known = new Map(before);
  for (const change of changes) {
    const key = getCookieIdentityKey(change.cookie);
    const base = {
      id: firstId + entries.length,
      at,
      cookie: change.cookie,
      byCrumble: isOwnWrite(key)
    };
    if (change.removed) {
      known.delete(key);
      entries.push({ ...base, kind: removalKind(change.cause) });
      continue;
    }
    const previous = known.get(key);
    known.set(key, change.cookie);
    if (!previous) {
      entries.push({ ...base, kind: 'added' });
      continue;
    }
    const fields = changedFields(previous, change.cookie);
    if (fields.length) entries.push({ ...base, kind: 'changed', previous, fields });
  }
  return entries;
}

/** Newest first, capped. */
export function appendTimeline(
  timeline: TimelineEntry[],
  added: TimelineEntry[],
  max: number = MAX_TIMELINE
): TimelineEntry[] {
  if (!added.length) return timeline;
  return [...added.reverse(), ...timeline].slice(0, max);
}

/** Plain JSON for copying or saving. */
export function timelineToJson(entries: TimelineEntry[]) {
  return entries.map((entry) => ({
    at: new Date(entry.at).toISOString(),
    kind: entry.kind,
    by: entry.byCrumble ? 'crumble' : 'site',
    name: entry.cookie.name,
    domain: entry.cookie.domain,
    path: entry.cookie.path,
    value: entry.cookie.value,
    ...(entry.previous ? { previousValue: entry.previous.value, changed: entry.fields } : {})
  }));
}
