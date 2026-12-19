import { useEffect, useState, type ReactNode } from 'react';
import { getCookieIdentityKey } from '../../../app/cookie-data.js';
import type { Cookie } from '../../services/cookies';
import { siteOfCookie } from '../../state/selectors';
import {
  STORAGE_AREAS,
  cookieDiffCount,
  filterCookieDiff,
  recordingToJson,
  storageDiffCount,
  type StorageDiff
} from '../../state/recording';
import type { ChangedField } from '../../state/timeline';
import { useAppState, useController } from '../app-context';
import { hostOf } from '../format';
import { EmptyState } from './Status';
import { CheckIcon } from '../../components/value/icons';
import { Sheet } from './Detail';

const FIELD_LABEL: Record<ChangedField, string> = {
  value: 'value',
  expires: 'expiry',
  session: 'session/persistent',
  secure: 'Secure',
  httpOnly: 'HttpOnly',
  sameSite: 'SameSite',
  hostOnly: 'host-only'
};

const AREA_LABEL = { localStorage: 'localStorage', sessionStorage: 'sessionStorage' } as const;

function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Shown under the header while recording. */
export function RecordingBar() {
  const controller = useController();
  const startedAt = useAppState((s) => s.recording?.at ?? null);
  const site = useAppState((s) => s.recording?.site ?? '');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  if (startedAt === null) return null;
  return (
    <div className="p-rec" role="status">
      <span className="p-rec-dot" aria-hidden="true" />
      <span className="p-rec-text">
        Recording{site ? ` from ${site}` : ''}
        <span className="p-rec-time">{duration(now - startedAt)}</span>
      </span>
      <span className="p-spacer" />
      <button type="button" className="p-rec-btn" onClick={() => controller.cancelRecording()}>
        Cancel
      </button>
      <button
        type="button"
        className="p-rec-btn is-primary"
        onClick={() => void controller.stopRecording()}
      >
        Stop
      </button>
    </div>
  );
}

export function RecordingSheet() {
  const controller = useController();
  const result = useAppState((s) => s.recordingResult);
  const mask = useAppState((s) => s.settings.mask);
  const [scope, setScope] = useState<'site' | 'all'>('site');
  const [confirming, setConfirming] = useState(false);
  if (!result) return null;

  const site = result.before.site;
  const siteCookies = filterCookieDiff(result.cookies, (cookie) => siteOfCookie(cookie) === site);
  const elsewhere = cookieDiffCount(result.cookies) - cookieDiffCount(siteCookies);
  const cookies = scope === 'site' && site ? siteCookies : result.cookies;
  const storageCount = STORAGE_AREAS.reduce((n, area) => n + storageDiffCount(result[area]), 0);
  const total = cookieDiffCount(cookies) + storageCount;
  const comparable = result.localStorage !== null;

  return (
    <Sheet
      label="Recording"
      backLabel="Back"
      onBack={() => controller.close()}
      actions={
        site && elsewhere ? (
          <div className="p-segment is-small" role="group" aria-label="Show cookies for">
            <button
              type="button"
              className={scope === 'site' ? 'is-on' : ''}
              aria-pressed={scope === 'site'}
              onClick={() => setScope('site')}
            >
              {site}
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
        ) : null
      }
      footer={
        confirming ? (
          <>
            <span className="p-foot-hint">Put these {total} back as they were? You can undo.</span>
            <span className="p-spacer" />
            <button type="button" className="p-btn" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="p-btn is-primary"
              onClick={() => void controller.restoreRecording(cookies, true)}
            >
              Restore
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="p-btn"
              disabled={!total}
              onClick={() =>
                void controller.copy(
                  JSON.stringify(recordingToJson(result, cookies), null, 2),
                  'changes as JSON'
                )
              }
            >
              Copy JSON
            </button>
            <button
              type="button"
              className="p-btn"
              title="Save the current cookies and storage as a profile"
              onClick={() => controller.open({ kind: 'profiles' })}
            >
              Save as profile…
            </button>
            <span className="p-spacer" />
            <button
              type="button"
              className="p-btn"
              disabled={!total}
              onClick={() => setConfirming(true)}
            >
              Restore start…
            </button>
          </>
        )
      }
    >
      <h2 className="p-tl-heading">What changed</h2>
      <p className="p-sheet-sub">
        {timeOf(result.before.at)} to {timeOf(result.after.at)} ·{' '}
        {duration(result.after.at - result.before.at)}
        {total ? ` · ${total} change${total === 1 ? '' : 's'}` : ''}
      </p>

      {total === 0 ? (
        <EmptyState
          compact
          icon={<CheckIcon size={20} />}
          title="Nothing changed"
          text={
            scope === 'site' && elsewhere
              ? `No changes on ${site}. ${elsewhere} cookie change${elsewhere === 1 ? '' : 's'} on other sites.`
              : 'Cookies and page storage are the same as when you started.'
          }
        />
      ) : null}

      {cookieDiffCount(cookies) ? (
        <Section title="Cookies" count={cookieDiffCount(cookies)}>
          {cookies.added.map((cookie) => (
            <CookieItem
              key={`a${getCookieIdentityKey(cookie)}`}
              kind="added"
              cookie={cookie}
              mask={mask}
            />
          ))}
          {cookies.changed.map((change) => (
            <CookieItem
              key={`c${getCookieIdentityKey(change.after)}`}
              kind="changed"
              cookie={change.after}
              before={change.before}
              fields={change.fields}
              mask={mask}
            />
          ))}
          {cookies.removed.map((cookie) => (
            <CookieItem
              key={`r${getCookieIdentityKey(cookie)}`}
              kind="removed"
              cookie={cookie}
              mask={mask}
            />
          ))}
        </Section>
      ) : null}

      {STORAGE_AREAS.map((area) => {
        const diff = result[area];
        return diff && storageDiffCount(diff) ? (
          <Section key={area} title={AREA_LABEL[area]} count={storageDiffCount(diff)}>
            <StorageItems diff={diff} mask={mask} />
          </Section>
        ) : null;
      })}

      {!comparable ? (
        <p className="p-filter-hint">
          The page moved to another origin (or couldn’t be read), so its storage wasn’t compared.
        </p>
      ) : null}
    </Sheet>
  );
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const timeOf = (ms: number) => timeFormat.format(new Date(ms));

function Section({
  title,
  count,
  children
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="p-rec-section">
      <h3 className="p-rec-section-title">
        {title} <span className="p-group-count">{count}</span>
      </h3>
      <ol className="p-tl" aria-label={`${title} changes`}>
        {children}
      </ol>
    </section>
  );
}

const KIND_LABEL = { added: 'Added', changed: 'Changed', removed: 'Removed' } as const;

function CookieItem({
  kind,
  cookie,
  before,
  fields,
  mask
}: {
  kind: 'added' | 'changed' | 'removed';
  cookie: Cookie;
  before?: Cookie;
  fields?: ChangedField[];
  mask: boolean;
}) {
  return (
    <DiffItem
      kind={kind}
      name={cookie.name}
      sub={hostOf(cookie)}
      detail={
        kind === 'changed' && fields
          ? `Changed ${fields.map((f) => FIELD_LABEL[f]).join(', ')}`
          : ''
      }
      before={kind === 'changed' && fields?.includes('value') ? before?.value : undefined}
      value={kind === 'changed' && !fields?.includes('value') ? undefined : cookie.value}
      mask={mask}
    />
  );
}

function StorageItems({ diff, mask }: { diff: StorageDiff; mask: boolean }) {
  return (
    <>
      {diff.added.map((entry) => (
        <DiffItem
          key={`a${entry.key}`}
          kind="added"
          name={entry.key}
          value={entry.value}
          mask={mask}
        />
      ))}
      {diff.changed.map((change) => (
        <DiffItem
          key={`c${change.key}`}
          kind="changed"
          name={change.key}
          before={change.before}
          value={change.after}
          mask={mask}
        />
      ))}
      {diff.removed.map((entry) => (
        <DiffItem
          key={`r${entry.key}`}
          kind="removed"
          name={entry.key}
          value={entry.value}
          mask={mask}
        />
      ))}
    </>
  );
}

function DiffItem({
  kind,
  name,
  sub = '',
  detail = '',
  before,
  value,
  mask
}: {
  kind: 'added' | 'changed' | 'removed';
  name: string;
  sub?: string;
  detail?: string;
  before?: string | undefined;
  value?: string | undefined;
  mask: boolean;
}) {
  return (
    <li className={`p-tl-item is-${kind}`}>
      <span className={`p-tl-kind is-${kind}`}>{KIND_LABEL[kind]}</span>
      <div className="p-tl-main">
        <div className="p-tl-title">
          <span className="p-tl-name is-static">{name}</span>
          {sub ? <span className="p-tl-host">{sub}</span> : null}
        </div>
        {detail ? <p className="p-tl-fields">{detail}</p> : null}
        {mask || value === undefined ? null : (
          <div className="p-tl-diff">
            {before !== undefined ? (
              <span className="p-tl-val is-old" aria-label="Before">
                {before || '(empty)'}
              </span>
            ) : null}
            <span
              className={`p-tl-val${kind === 'removed' ? ' is-gone' : ' is-new'}`}
              {...(before !== undefined ? { 'aria-label': 'After' } : {})}
            >
              {value || '(empty)'}
            </span>
          </div>
        )}
      </div>
    </li>
  );
}
