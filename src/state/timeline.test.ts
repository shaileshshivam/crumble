import { describe, expect, it } from 'vitest';
import { getCookieIdentityKey } from '../../app/cookie-data.js';
import { makeCookie } from '../test/fakes';
import {
  MAX_TIMELINE,
  appendTimeline,
  changedFields,
  timelineEntries,
  timelineToJson,
  type TimelineEntry
} from './timeline';

const sid = makeCookie({
  name: 'sid',
  domain: 'a.com',
  value: 'v1',
  session: false,
  expirationDate: 2e9
});
const sessionVersion = { ...sid, session: true };
delete (sessionVersion as Partial<typeof sid>).expirationDate;
const known = (...cookies: ReturnType<typeof makeCookie>[]) =>
  new Map(cookies.map((cookie) => [getCookieIdentityKey(cookie), cookie]));
const never = () => false;

describe('timeline', () => {
  it('lists the fields that differ, ignoring sub-second expiry jitter', () => {
    expect(changedFields(sid, { ...sid, value: 'v2', secure: !sid.secure })).toEqual([
      'value',
      'secure'
    ]);
    expect(changedFields(sid, { ...sid, expirationDate: 2e9 + 0.4 })).toEqual([]);
    expect(changedFields(sid, { ...sid, expirationDate: 2e9 + 3600 })).toEqual(['expires']);
    expect(changedFields(sid, sessionVersion)).toEqual(['session']);
  });

  it('classifies additions, changes and removals by cause', () => {
    const fresh = makeCookie({ name: 'new', domain: 'a.com' });
    const entries = timelineEntries(
      [
        { removed: false, cookie: fresh, cause: 'explicit' },
        { removed: false, cookie: { ...sid, value: 'v2' }, cause: 'explicit' },
        { removed: true, cookie: sid, cause: 'expired' },
        { removed: true, cookie: fresh, cause: 'evicted' },
        { removed: true, cookie: fresh, cause: 'explicit' }
      ],
      known(sid),
      1000,
      7,
      never
    );
    expect(entries.map((e) => [e.id, e.kind])).toEqual([
      [7, 'added'],
      [8, 'changed'],
      [9, 'expired'],
      [10, 'evicted'],
      [11, 'removed']
    ]);
    expect(entries[1]).toMatchObject({ previous: { value: 'v1' }, fields: ['value'] });
  });

  it('skips a cookie set again with nothing different', () => {
    const entries = timelineEntries(
      [{ removed: false, cookie: { ...sid }, cause: 'explicit' }],
      known(sid),
      1,
      1,
      never
    );
    expect(entries).toEqual([]);
  });

  it('marks Crumble’s own writes', () => {
    const [entry] = timelineEntries(
      [{ removed: false, cookie: { ...sid, value: 'mine' }, cause: 'explicit' }],
      known(sid),
      1,
      1,
      (key) => key === getCookieIdentityKey(sid)
    );
    expect(entry?.byCrumble).toBe(true);
  });

  it('keeps the newest entries first and caps the log', () => {
    const make = (id: number) =>
      ({ id, at: id, kind: 'added', cookie: sid, byCrumble: false }) as TimelineEntry;
    const long = Array.from({ length: MAX_TIMELINE }, (_, i) => make(MAX_TIMELINE - i));
    const next = appendTimeline(long, [make(MAX_TIMELINE + 1), make(MAX_TIMELINE + 2)]);
    expect(next).toHaveLength(MAX_TIMELINE);
    expect(next.slice(0, 2).map((e) => e.id)).toEqual([MAX_TIMELINE + 2, MAX_TIMELINE + 1]);
    expect(
      timelineToJson([{ ...make(1), kind: 'changed', previous: sid, fields: ['value'] }])[0]
    ).toMatchObject({
      kind: 'changed',
      by: 'site',
      previousValue: 'v1',
      changed: ['value']
    });
  });
});
