import { memo, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  getCookieIdentityKey,
  getCookiePartitionSite,
  isCookiePinned
} from '../../../app/cookie-data.js';
import { CopyButton } from '../../components/value/CopyButton';
import { KindIcons } from '../../components/value/icons';
import {
  policyIssues,
  selectVisibleCookies,
  selectVisibleStorage,
  storagePinKey
} from '../../state/selectors';
import type { Cookie } from '../../services/cookies';
import { useAppState, useController } from '../app-context';
import {
  byteSize,
  cookieKind,
  expiresSoon,
  explainIssue,
  partitionHint,
  formatBytes,
  hostOf,
  shortExpiry,
  shortIssue,
  valueTag
} from '../format';

/** Arrow keys move between rows; C copies the focused row's value. */
function onListKeyDown(event: KeyboardEvent<HTMLElement>) {
  const target = event.target as HTMLElement;
  if (!target.classList.contains('p-row-main')) return;
  const rows = [...(event.currentTarget.querySelectorAll<HTMLElement>('.p-row-main') ?? [])];
  const index = rows.indexOf(target);
  const focus = (i: number) => {
    event.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, i))]?.focus();
  };
  switch (event.key) {
    case 'ArrowDown':
      return focus(index + 1);
    case 'ArrowUp':
      if (index === 0) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('.p-search input')?.focus();
        return;
      }
      return focus(index - 1);
    case 'Home':
      return focus(0);
    case 'End':
      return focus(rows.length - 1);
    case 'c':
    case 'C':
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      target.parentElement?.querySelector<HTMLButtonElement>('.p-row-copy')?.click();
  }
}

interface RowProps {
  id: string;
  icon: ReactNode;
  name: string;
  tags: Array<{ label: string; tone?: 'warn'; title?: string }>;
  preview: string;
  /** Hide the value (shoulder-surfing protection); type tags stay visible. */
  masked: boolean;
  meta: ReactNode;
  metaTone?: 'warn';
  pinned: boolean;
  /** Time of the last live change; remounting the flash restarts its animation. */
  changedAt: number | undefined;
  copyText: string;
  onOpen(): void;
  onCopied(label: string): void;
}

const Row = memo(function Row(props: RowProps) {
  return (
    <li className={props.pinned ? 'p-row is-pinned' : 'p-row'} data-id={props.id}>
      {props.changedAt !== undefined ? (
        <span key={props.changedAt} className="p-row-flash" aria-hidden="true" />
      ) : null}
      <button
        type="button"
        className="p-row-main"
        onClick={props.onOpen}
        aria-label={`${props.name}${props.pinned ? ', pinned' : ''}`}
      >
        <span className="p-row-icon" aria-hidden="true">
          {props.icon}
          {props.pinned ? <span className="p-pin-dot" /> : null}
        </span>
        <span className="p-row-text">
          <span className="p-row-title">
            <span className="p-row-name">{props.name}</span>
            {props.tags.map((tag) => (
              <span
                key={tag.label}
                className={`p-tag${tag.tone ? ` is-${tag.tone}` : ''}`}
                title={tag.title}
              >
                {tag.label}
              </span>
            ))}
          </span>
          {props.masked ? (
            <span className="p-row-preview">
              <span className="p-redacted" role="img" aria-label="Value hidden" />
            </span>
          ) : (
            <span className="p-row-preview">{props.preview || '(empty)'}</span>
          )}
        </span>
        <span className={`p-row-meta${props.metaTone ? ` is-${props.metaTone}` : ''}`}>
          {props.meta}
        </span>
      </button>
      <CopyButton
        className="p-row-copy"
        text={props.copyText}
        label={`Copy value of ${props.name}`}
        onCopied={props.onCopied}
      />
    </li>
  );
});

function useNow() {
  // Stable per mount; the list re-renders on data changes anyway.
  const [now] = useState(() => Date.now());
  return now;
}

export function CookieList() {
  const controller = useController();
  const cookies = useAppState(selectVisibleCookies);
  const pins = useAppState((s) => s.cookiePins);
  const mask = useAppState((s) => s.settings.mask);
  const siteMode = useAppState((s) => s.siteMode);
  const changedAt = useAppState((s) => s.changedAt);
  const now = useNow();
  const onCopied = (label: string) =>
    controller.notify(label.replace(/^Copy/, 'Copied'), 'success');

  return (
    <ul className="p-list" aria-label="Cookies" onKeyDown={onListKeyDown}>
      {cookies.map((cookie) => {
        const id = getCookieIdentityKey(cookie);
        const kind = cookieKind(cookie);
        const Icon = KindIcons[kind];
        const tag = valueTag(cookie.value);
        const tags: RowProps['tags'] = [];
        if (tag) tags.push({ label: tag });
        const partition = getCookiePartitionSite(cookie);
        if (partition) tags.push({ label: 'Partitioned', title: partitionHint(partition) });
        const issues = policyIssues(cookie);
        const [firstIssue] = issues;
        if (firstIssue) {
          tags.push({
            label:
              issues.length > 1
                ? `${shortIssue(firstIssue)} +${issues.length - 1}`
                : shortIssue(firstIssue),
            tone: 'warn',
            title: issues.map(explainIssue).join('\n')
          });
        }
        return (
          <Row
            key={id}
            id={id}
            icon={<Icon size={15} />}
            name={cookie.name}
            tags={tags}
            preview={cookie.value}
            masked={mask}
            meta={siteMode === 'all' ? hostOf(cookie) : shortExpiry(cookie, now)}
            {...(siteMode !== 'all' && expiresSoon(cookie, now)
              ? { metaTone: 'warn' as const }
              : {})}
            pinned={isCookiePinned(pins, cookie)}
            changedAt={changedAt[id]}
            copyText={cookie.value}
            onOpen={() => controller.select(id)}
            onCopied={onCopied}
          />
        );
      })}
    </ul>
  );
}

export function StorageList() {
  const controller = useController();
  const entries = useAppState(selectVisibleStorage);
  const area = useAppState((s) => s.storage.area);
  const origin = useAppState((s) => s.storage.origin);
  const pins = useAppState((s) => s.storagePins);
  const mask = useAppState((s) => s.settings.mask);
  const onCopied = (label: string) =>
    controller.notify(label.replace(/^Copy/, 'Copied'), 'success');

  return (
    <ul
      className="p-list"
      aria-label={area === 'sessionStorage' ? 'Session storage' : 'Local storage'}
      onKeyDown={onListKeyDown}
    >
      {entries.map((entry) => {
        const tag = valueTag(entry.value);
        return (
          <Row
            key={entry.key}
            id={entry.key}
            icon={<KindIcons.storage size={15} />}
            name={entry.key}
            tags={tag ? [{ label: tag }] : []}
            preview={entry.value}
            masked={mask}
            meta={formatBytes(byteSize(entry.value))}
            pinned={Boolean(pins[storagePinKey(area ?? '', origin, entry.key)])}
            changedAt={undefined}
            copyText={entry.value}
            onOpen={() => controller.select(entry.key)}
            onCopied={onCopied}
          />
        );
      })}
    </ul>
  );
}

export type { Cookie };
