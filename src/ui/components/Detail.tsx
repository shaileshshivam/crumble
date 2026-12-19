import { getCookieIdentityKey } from '../../../app/cookie-data.js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  formatSameSite,
  getCookiePartitionSite,
  isCookiePinned
} from '../../../app/cookie-data.js';
import { evaluateCookiePolicies } from '../../../app/policy-checks.js';
import { CopyButton } from '../../components/value/CopyButton';
import { PopMenu } from './PopMenu';
import {
  CheckIcon,
  ChevronIcon,
  BackIcon,
  LockIcon,
  PinIcon,
  TrashIcon,
  WarnIcon
} from '../../components/value/icons';
import { ValueViewer } from '../../components/value/ValueViewer';
import { copyText } from '../../lib/clipboard';
import {
  selectSelectedCookie,
  selectSelectedStorageEntry,
  storagePinKey
} from '../../state/selectors';
import type { Cookie } from '../../services/cookies';
import { useAppState, useController } from '../app-context';
import { parseFlag } from '../../state/flags';
import { Switch } from './Flags';
import { COOKIE_MAX_BYTES, cookieBytes } from '../../state/sizes';
import { checkCookie, explainRule, siteOf } from '../../state/send-check';
import { registrableDomain } from '../../services/permissions';
import { siteOfCookie } from '../../state/selectors';
import {
  byteSize,
  cookieCopyFormats,
  explainIssue,
  partitionHint,
  formatBytes,
  hostOf,
  longDate,
  relativeTime,
  storageCopyFormats,
  type CopyFormat
} from '../format';

export function Sheet({
  backLabel,
  onBack,
  actions,
  footer,
  label = 'Details',
  children
}: {
  backLabel: string;
  onBack(): void;
  actions?: ReactNode;
  footer: ReactNode;
  /** Accessible name of the sheet region. */
  label?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Move focus into the sheet for keyboard and screen-reader users.
    ref.current?.querySelector<HTMLElement>('.p-back')?.focus();
  }, []);
  return (
    <section className="p-sheet p-enter" ref={ref} aria-label={label}>
      <div className="p-sheet-top">
        <button type="button" className="p-back" onClick={onBack}>
          <BackIcon size={17} />
          {backLabel}
        </button>
        <span className="p-spacer" />
        {actions}
      </div>
      <div className="p-sheet-body">{children}</div>
      <div className="p-sheet-foot">{footer}</div>
    </section>
  );
}

/** Copy formats shown as buttons; the rest are under More. */
const PRIMARY_FORMATS = 3;

function CopyAs({ formats, onCopied }: { formats: CopyFormat[]; onCopied(label: string): void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="p-copy-as" role="group" aria-label="Copy as">
      <span className="p-copy-as-label">Copy as</span>
      {formats.slice(0, PRIMARY_FORMATS).map((format) => (
        <button
          key={format.label}
          type="button"
          className={`p-pill${copied === format.label ? ' is-copied' : ''}`}
          aria-label={format.label}
          onClick={async () => {
            if (await copyText(format.text)) {
              setCopied(format.label);
              onCopied(`Copied as ${format.label}`);
            }
          }}
        >
          {/* The check takes the label's place in the same cell, so the pill
              keeps its width and the row does not shift. */}
          <span className="p-pill-stack" aria-hidden="true">
            <span className="p-pill-text">{format.label}</span>
            <CheckIcon size={12} className="p-pill-done" />
          </span>
        </button>
      ))}
      {formats.length > PRIMARY_FORMATS ? (
        <div className="p-menu-anchor">
          <button
            type="button"
            className="p-pill"
            aria-haspopup="menu"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            More
            <ChevronIcon size={10} className={`p-pill-chev${more ? ' is-open' : ''}`} />
          </button>
          {more ? (
            <PopMenu
              label="More formats"
              className="p-copy-more"
              onClose={() => setMore(false)}
              items={formats.slice(PRIMARY_FORMATS).map((format) => ({
                label: format.label,
                run: () =>
                  void copyText(format.text).then(
                    (ok) => ok && onCopied(`Copied as ${format.label}`)
                  )
              }))}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Prop({
  label,
  value,
  copy,
  mono,
  onCopied
}: {
  label: string;
  value: ReactNode;
  copy?: string | undefined;
  mono?: boolean;
  onCopied(label: string): void;
}) {
  return (
    <div className="p-prop">
      <span className="p-prop-k">{label}</span>
      <span className={`p-prop-v${mono ? ' is-mono' : ''}`}>{value}</span>
      {copy ? (
        <CopyButton
          size="sm"
          className="p-prop-copy"
          text={copy}
          label={`Copy ${label.toLowerCase()}`}
          onCopied={onCopied}
        />
      ) : (
        <span className="p-prop-copy-gap" />
      )}
    </div>
  );
}

function ValueBlock({ name, value }: { name: string; value: string }) {
  const mask = useAppState((s) => s.settings.mask);
  const [reveal, setReveal] = useState(false);
  if (mask && !reveal) {
    return (
      <div className="p-masked">
        <LockIcon size={14} />
        <span className="p-masked-text">Hidden while values are masked</span>
        <button type="button" className="p-link-btn" onClick={() => setReveal(true)}>
          Reveal
        </button>
      </div>
    );
  }
  return <ValueViewer key={`${name}\u0000${value}`} name={name} raw={value} />;
}

/** Whether the open page's own requests carry this cookie, for cookies of its site. */
function pageVerdict(cookie: Cookie, tabUrl: string, now: number) {
  if (!/^https?:/.test(tabUrl)) return null;
  const url = new URL(tabUrl);
  if (siteOfCookie(cookie) !== registrableDomain(url.hostname.toLowerCase())) return null;
  const verdict = checkCookie(cookie, url, 'same-site', siteOf(url), now);
  return {
    sent: verdict.sent,
    reasons: verdict.blocked.map((rule) => explainRule(rule, cookie, url).toLowerCase()).join('; ')
  };
}

/** Switch for an on/off value, with a pointer to the toggle strip. */
function FlagControl({
  value,
  pinned,
  onToggle
}: {
  value: string;
  pinned: boolean;
  onToggle(): void;
}) {
  const flag = parseFlag(value);
  if (!flag) return null;
  return (
    <span className="p-flag-control">
      <Switch on={flag.on} label={`Turn ${flag.on ? 'off' : 'on'}`} onToggle={onToggle} />
      <span className="p-flag-control-text">
        {flag.on ? 'On' : 'Off'}
        <span className="p-faint">
          {pinned ? ' · in the toggles above the list' : ' · pin it for a switch above the list'}
        </span>
      </span>
    </span>
  );
}

export function CookieDetail() {
  const controller = useController();
  const cookie = useAppState(selectSelectedCookie);
  const pins = useAppState((s) => s.cookiePins);
  const locks = useAppState((s) => s.cookieLocks);
  const tabUrl = useAppState((s) => s.tab.url);
  const [now] = useState(() => Date.now());
  // Keep showing the last version if the site deletes it while it's open.
  const [lastSeen, setLastSeen] = useState<Cookie | null>(cookie);
  if (cookie && cookie !== lastSeen) setLastSeen(cookie);
  const shown = cookie ?? lastSeen;
  if (!shown) return null;

  const gone = !cookie;
  const onCopied = (label: string) =>
    controller.notify(label.replace(/^Copy\b/, 'Copied'), 'success');
  const pinned = isCookiePinned(pins, shown);
  const locked = Boolean(locks[getCookieIdentityKey(shown)]);
  const host = hostOf(shown);
  const partition = getCookiePartitionSite(shown);
  const issues = evaluateCookiePolicies(shown);
  // Marking Secure is only safe when the site is on HTTPS; on an HTTP-only
  // site the browser would stop sending the cookie.
  const canMakeSecure = !shown.secure && tabUrl.startsWith('https:') && !gone;
  const expiresMs = shown.expirationDate ? shown.expirationDate * 1000 : null;
  const thisPage = pageVerdict(shown, tabUrl, now);

  return (
    <Sheet
      backLabel="Cookies"
      onBack={() => controller.select(null)}
      actions={
        <>
          <button
            type="button"
            className={`p-icon-btn${locked ? ' is-on' : ''}`}
            aria-pressed={locked}
            aria-label={locked ? 'Unlock value' : 'Lock value'}
            title={locked ? 'Unlock' : 'Lock at this value: put it back if it changes while open'}
            disabled={gone && !locked}
            onClick={() => controller.toggleCookieLock(shown)}
          >
            <LockIcon size={16} />
          </button>
          <button
            type="button"
            className={`p-icon-btn${pinned ? ' is-on' : ''}`}
            aria-pressed={pinned}
            aria-label={pinned ? 'Unpin' : 'Pin to top'}
            title={pinned ? 'Unpin' : 'Pin to top'}
            disabled={gone}
            onClick={() => controller.toggleCookiePin(shown)}
          >
            <PinIcon size={16} />
          </button>
        </>
      }
      footer={
        <>
          <button
            type="button"
            className="p-btn is-primary is-grow"
            onClick={async () => (await copyText(shown.value)) && onCopied('Copied value')}
          >
            Copy value
          </button>
          <button
            type="button"
            className="p-btn"
            disabled={gone}
            onClick={() => controller.open({ kind: 'cookie-editor', cookie: shown })}
          >
            Edit
          </button>
          <button
            type="button"
            className="p-btn is-icon is-danger"
            aria-label={`Delete ${shown.name}`}
            title="Delete"
            disabled={gone}
            onClick={() => void controller.deleteCookies([shown])}
          >
            <TrashIcon size={15} />
          </button>
        </>
      }
    >
      {gone ? (
        <div className="p-banner is-warn" role="status">
          <WarnIcon size={15} />
          <span>This cookie was removed (by the site or another tab). You can still copy it.</span>
        </div>
      ) : null}
      <div className="p-head">
        <div className="p-head-row">
          <h2 className="p-title">
            {shown.name === '' ? <span className="p-placeholder">(empty name)</span> : shown.name}
          </h2>
          <CopyButton text={shown.name} label="Copy name" onCopied={onCopied} />
        </div>
        <p className="p-subline">
          {partition
            ? `Set by ${host}, embedded on ${partition.replace(/^https?:\/\//, '')}`
            : `${host} · path ${shown.path}`}
        </p>
        <div className="p-badges">
          <span className="p-tag">
            {expiresMs ? `Expires ${relativeTime(expiresMs, now)}` : 'Session'}
          </span>
          {shown.secure ? <span className="p-tag">Secure</span> : null}
          {shown.httpOnly ? <span className="p-tag">HttpOnly</span> : null}
          <span className="p-tag">{shown.hostOnly ? 'Host-only' : 'Subdomains'}</span>
          {partition ? (
            <span className="p-tag" title={partitionHint(partition)}>
              Partitioned
            </span>
          ) : null}
        </div>
      </div>

      <ValueBlock name={shown.name} value={shown.value} />
      <CopyAs formats={cookieCopyFormats(shown)} onCopied={onCopied} />

      {issues.length ? (
        <div className="p-banner is-warn">
          <WarnIcon size={15} />
          <div>
            <strong>{issues.length === 1 ? 'One warning.' : `${issues.length} warnings.`}</strong>
            <ul className="p-issues">
              {issues.map((issue) => (
                <li key={issue.code}>{explainIssue(issue.code)}</li>
              ))}
            </ul>
            {canMakeSecure ? (
              <div className="p-banner-actions">
                <button
                  type="button"
                  className="p-btn is-small"
                  onClick={() => void controller.saveCookie({ ...shown, secure: true }, shown)}
                >
                  Mark Secure
                </button>
                <span>Undoable. The site may set it again without Secure.</span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="p-props">
        {locked ? (
          <Prop
            label="Lock"
            value={
              <span className="p-page-verdict">
                <span>Locked at this value. Put back if it changes while this panel is open.</span>
                <button
                  type="button"
                  className="p-link-btn is-inline"
                  onClick={() => controller.toggleCookieLock(shown)}
                >
                  Unlock
                </button>
              </span>
            }
            onCopied={onCopied}
          />
        ) : null}
        {parseFlag(shown.value) && !gone ? (
          <Prop
            label="On/off"
            value={
              <FlagControl
                value={shown.value}
                pinned={pinned}
                onToggle={() => void controller.toggleCookieFlag(shown)}
              />
            }
            onCopied={onCopied}
          />
        ) : null}
        {thisPage ? (
          <Prop
            label="This page"
            value={
              <span className="p-page-verdict">
                <span className={thisPage.sent ? 'is-sent' : 'is-blocked'}>
                  {thisPage.sent ? 'Sent with its requests' : `Not sent: ${thisPage.reasons}`}
                </span>
                <button
                  type="button"
                  className="p-link-btn is-inline"
                  onClick={() => controller.open({ kind: 'send-check' })}
                >
                  Check another request
                </button>
              </span>
            }
            onCopied={onCopied}
          />
        ) : null}
        <Prop label="Domain" value={shown.domain} copy={shown.domain} mono onCopied={onCopied} />
        <Prop
          label="Sent to"
          value={shown.hostOnly ? `${host} only` : `${host} and all subdomains`}
          onCopied={onCopied}
        />
        <Prop label="Path" value={shown.path} copy={shown.path} mono onCopied={onCopied} />
        <Prop
          label="Expires"
          value={
            expiresMs
              ? `${longDate(expiresMs)} · ${relativeTime(expiresMs, now)}`
              : 'When the browser closes'
          }
          copy={expiresMs ? new Date(expiresMs).toISOString() : undefined}
          onCopied={onCopied}
        />
        <Prop label="SameSite" value={formatSameSite(shown.sameSite)} onCopied={onCopied} />
        <Prop label="Secure" value={shown.secure ? 'Yes, HTTPS only' : 'No'} onCopied={onCopied} />
        <Prop
          label="HttpOnly"
          value={shown.httpOnly ? 'Yes, hidden from page scripts' : 'No, page scripts can read it'}
          onCopied={onCopied}
        />
        {partition ? (
          <Prop label="Partition" value={partition} copy={partition} mono onCopied={onCopied} />
        ) : null}
        <Prop
          label="Size"
          value={
            <span className="p-page-verdict">
              <span>
                {formatBytes(cookieBytes(shown))} of {formatBytes(COOKIE_MAX_BYTES)} limit
              </span>
              <button
                type="button"
                className="p-link-btn is-inline"
                onClick={() => controller.open({ kind: 'sizes' })}
              >
                Size and limits
              </button>
            </span>
          }
          onCopied={onCopied}
        />
        {shown.storeId && shown.storeId !== '0' ? (
          <Prop label="Store" value={shown.storeId} onCopied={onCopied} />
        ) : null}
      </div>
    </Sheet>
  );
}

export function StorageDetail() {
  const controller = useController();
  const entry = useAppState(selectSelectedStorageEntry);
  const storage = useAppState((s) => s.storage);
  const pins = useAppState((s) => s.storagePins);
  if (!entry || !storage.area) return null;
  const area = storage.area;
  const onCopied = (label: string) =>
    controller.notify(label.replace(/^Copy\b/, 'Copied'), 'success');
  const pinned = Boolean(pins[storagePinKey(area, storage.origin, entry.key)]);

  return (
    <Sheet
      backLabel={area === 'localStorage' ? 'Local storage' : 'Session storage'}
      onBack={() => controller.select(null)}
      actions={
        <button
          type="button"
          className={`p-icon-btn${pinned ? ' is-on' : ''}`}
          aria-pressed={pinned}
          aria-label={pinned ? 'Unpin' : 'Pin to top'}
          onClick={() => controller.toggleStoragePin(entry.key)}
        >
          <PinIcon size={16} />
        </button>
      }
      footer={
        <>
          <button
            type="button"
            className="p-btn is-primary is-grow"
            onClick={async () => (await copyText(entry.value)) && onCopied('Copied value')}
          >
            Copy value
          </button>
          <button
            type="button"
            className="p-btn"
            onClick={() => controller.open({ kind: 'storage-editor', key: entry.key })}
          >
            Edit
          </button>
          <button
            type="button"
            className="p-btn is-icon is-danger"
            aria-label={`Delete ${entry.key}`}
            title="Delete"
            onClick={() => void controller.removeStorageEntries([entry.key])}
          >
            <TrashIcon size={15} />
          </button>
        </>
      }
    >
      <div className="p-head">
        <div className="p-head-row">
          <h2 className="p-title">
            {entry.key === '' ? <span className="p-placeholder">(empty name)</span> : entry.key}
          </h2>
          <CopyButton text={entry.key} label="Copy key" onCopied={onCopied} />
        </div>
        <p className="p-subline">
          {area} · {storage.origin}
        </p>
      </div>
      <ValueBlock name={entry.key} value={entry.value} />
      <CopyAs formats={storageCopyFormats(area, entry.key, entry.value)} onCopied={onCopied} />
      <div className="p-banner is-neutral">
        <WarnIcon size={15} />
        <span>
          <strong>Readable by page scripts.</strong> Avoid storing secrets here.
        </span>
      </div>
      <div className="p-props">
        {parseFlag(entry.value) ? (
          <Prop
            label="On/off"
            value={
              <FlagControl
                value={entry.value}
                pinned={pinned}
                onToggle={() => void controller.toggleStorageFlag(entry)}
              />
            }
            onCopied={onCopied}
          />
        ) : null}
        <Prop label="Area" value={area} onCopied={onCopied} />
        <Prop
          label="Origin"
          value={storage.origin}
          copy={storage.origin}
          mono
          onCopied={onCopied}
        />
        <Prop
          label="Size"
          value={formatBytes(byteSize(entry.key + entry.value))}
          onCopied={onCopied}
        />
      </div>
    </Sheet>
  );
}
