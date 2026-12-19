import { useEffect, useState } from 'react';
import { getCookieIdentityKey } from '../../../app/cookie-data.js';
import { registrableDomain } from '../../services/permissions';
import { siteOfCookie } from '../../state/selectors';
import {
  timelineToJson,
  type ChangedField,
  type TimelineEntry,
  type TimelineKind
} from '../../state/timeline';
import { useAppState, useController } from '../app-context';
import { hostOf, longDate, relativeTime } from '../format';
import { Sheet } from './Detail';
import { EmptyState } from './Status';
import { ClockIcon } from '../../components/value/icons';

const KIND_LABEL: Record<TimelineKind, string> = {
  added: 'Added',
  changed: 'Changed',
  removed: 'Removed',
  expired: 'Expired',
  evicted: 'Evicted'
};

const KIND_HINT: Record<TimelineKind, string> = {
  added: 'A new cookie was set',
  changed: 'An existing cookie was set again with something different',
  removed: 'Deleted by the site or by Crumble',
  expired: 'Removed by the browser because it expired',
  evicted: 'Removed by the browser to stay within its cookie limits'
};

const FIELD_LABEL: Record<ChangedField, string> = {
  value: 'value',
  expires: 'expiry',
  session: 'session/persistent',
  secure: 'Secure',
  httpOnly: 'HttpOnly',
  sameSite: 'SameSite',
  hostOnly: 'host-only'
};

/** Re-renders periodically so "12 seconds ago" stays true. */
function useTicker(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

export function TimelineSheet() {
  const controller = useController();
  const timeline = useAppState((s) => s.timeline);
  const siteMode = useAppState((s) => s.siteMode);
  const domain = useAppState((s) => s.tab.domain);
  const [scope, setScope] = useState<'site' | 'all'>(siteMode);
  const now = useTicker(15_000);

  // Everything in view counts as seen.
  const newest = timeline[0]?.id ?? 0;
  useEffect(() => {
    controller.markTimelineSeen();
  }, [controller, newest]);

  const site = registrableDomain(domain.toLowerCase());
  const shown =
    scope === 'all' ? timeline : timeline.filter((entry) => siteOfCookie(entry.cookie) === site);

  return (
    <Sheet
      label="Activity"
      backLabel="Back"
      onBack={() => controller.close()}
      actions={
        <div className="p-segment is-small" role="group" aria-label="Show changes for">
          <button
            type="button"
            className={scope === 'site' ? 'is-on' : ''}
            aria-pressed={scope === 'site'}
            onClick={() => setScope('site')}
          >
            {site || 'This site'}
          </button>
          <button
            type="button"
            className={scope === 'all' ? 'is-on' : ''}
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
          >
            All sites
          </button>
        </div>
      }
      footer={
        <>
          <span className="p-foot-hint">
            {shown.length} change{shown.length === 1 ? '' : 's'} · while the panel is open
          </span>
          <span className="p-spacer" />
          <button
            type="button"
            className="p-btn"
            disabled={!shown.length}
            onClick={() =>
              void controller.copy(
                JSON.stringify(timelineToJson(shown), null, 2),
                'activity as JSON'
              )
            }
          >
            Copy JSON
          </button>
          <button
            type="button"
            className="p-btn"
            disabled={!timeline.length}
            onClick={() => controller.clearTimeline()}
          >
            Clear
          </button>
        </>
      }
    >
      <h2 className="p-tl-heading">Activity</h2>
      <p className="p-sheet-sub">
        Cookies set, changed and removed while Crumble is open, newest first.
      </p>
      {shown.length ? (
        <ol className="p-tl" aria-label="Cookie changes">
          {shown.map((entry) => (
            <TimelineItem key={entry.id} entry={entry} now={now} />
          ))}
        </ol>
      ) : (
        <EmptyState
          compact
          icon={<ClockIcon size={20} />}
          title="No changes yet"
          text="Use the site (sign in, accept a banner, navigate) and its cookie changes show up here."
        />
      )}
    </Sheet>
  );
}

function TimelineItem({ entry, now }: { entry: TimelineEntry; now: number }) {
  const controller = useController();
  const mask = useAppState((s) => s.settings.mask);
  const exists = useAppState((s) =>
    s.cookies.some((cookie) => getCookieIdentityKey(cookie) === getCookieIdentityKey(entry.cookie))
  );
  const { cookie, previous, kind } = entry;
  const valueChanged = entry.fields?.includes('value');

  return (
    <li className={`p-tl-item is-${kind}`}>
      <span className={`p-tl-kind is-${kind}`} title={KIND_HINT[kind]}>
        {KIND_LABEL[kind]}
      </span>
      <div className="p-tl-main">
        <div className="p-tl-title">
          {exists && kind !== 'removed' && kind !== 'expired' && kind !== 'evicted' ? (
            <button
              type="button"
              className="p-tl-name"
              onClick={() => {
                controller.close();
                controller.setScope('cookies');
                controller.select(getCookieIdentityKey(cookie));
              }}
            >
              {cookie.name}
            </button>
          ) : (
            <span className="p-tl-name is-static">{cookie.name}</span>
          )}
          <span className="p-tl-host">{hostOf(cookie)}</span>
        </div>
        {kind === 'changed' && entry.fields ? (
          <p className="p-tl-fields">
            Changed {entry.fields.map((f) => FIELD_LABEL[f]).join(', ')}
          </p>
        ) : null}
        {mask ? null : kind === 'changed' && valueChanged && previous ? (
          <div className="p-tl-diff">
            <span className="p-tl-val is-old" aria-label="Before">
              {previous.value || '(empty)'}
            </span>
            <span className="p-tl-val is-new" aria-label="After">
              {cookie.value || '(empty)'}
            </span>
          </div>
        ) : kind !== 'changed' ? (
          <div className="p-tl-diff">
            <span className={`p-tl-val${kind === 'added' ? ' is-new' : ' is-gone'}`}>
              {cookie.value || '(empty)'}
            </span>
          </div>
        ) : null}
        <p className="p-tl-meta">
          <time dateTime={new Date(entry.at).toISOString()} title={longDate(entry.at)}>
            {now - entry.at < 5000 ? 'just now' : relativeTime(entry.at, now)}
          </time>
          {entry.byLock ? ' · restored by lock' : entry.byCrumble ? ' · by Crumble' : ''}
        </p>
      </div>
    </li>
  );
}
