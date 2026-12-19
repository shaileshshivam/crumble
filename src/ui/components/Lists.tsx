import { memo, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  getCookieIdentityKey,
  getCookiePartitionSite,
  isCookiePinned
} from '../../../app/cookie-data.js';
import { CopyButton } from '../../components/value/CopyButton';
import { ChevronIcon, KindIcons, LockIcon, MoreIcon } from '../../components/value/icons';
import {
  policyIssues,
  selectCookieGroups,
  selectVisibleCookies,
  selectVisibleStorage,
  storagePinKey
} from '../../state/selectors';
import type { CookieGroup } from '../../state/selectors';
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
  const isRow = target.classList.contains('p-row-main');
  if (!isRow && !target.classList.contains('p-group-toggle')) return;
  const rows = [
    ...(event.currentTarget.querySelectorAll<HTMLElement>('.p-row-main, .p-group-toggle') ?? [])
  ];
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
      if (!isRow) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      target.parentElement?.querySelector<HTMLButtonElement>('.p-row-copy')?.click();
  }
}

interface RowProps {
  id: string;
  icon: ReactNode;
  name: string;
  /** Subdomain shown under the meta in the grouped view, e.g. "api". */
  subdomain?: string;
  tags: Array<{ label: string; tone?: 'warn' | 'lock'; title?: string }>;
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
                {tag.tone === 'lock' ? <LockIcon size={10} /> : null}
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
          {props.subdomain ? (
            <span className="p-row-sub" title={`Set for ${props.subdomain}`}>
              {props.subdomain}
            </span>
          ) : null}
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

/** Props shared by every cookie row, in the flat and grouped lists. */
function useCookieRowProps() {
  const controller = useController();
  const pins = useAppState((s) => s.cookiePins);
  const locks = useAppState((s) => s.cookieLocks);
  const mask = useAppState((s) => s.settings.mask);
  const changedAt = useAppState((s) => s.changedAt);
  const now = useNow();
  const onCopied = (label: string) =>
    controller.notify(label.replace(/^Copy/, 'Copied'), 'success');

  return (cookie: Cookie, meta: 'expiry' | 'host', site?: string) => {
    const id = getCookieIdentityKey(cookie);
    const Icon = KindIcons[cookieKind(cookie)];
    const tags: RowProps['tags'] = [];
    if (locks[id]) {
      tags.push({
        label: 'Locked',
        tone: 'lock',
        title: 'Crumble puts this value back if it changes while the panel is open'
      });
    }
    const tag = valueTag(cookie.value);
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
    const host = hostOf(cookie);
    const subdomain =
      site && host !== site && host.endsWith(`.${site}`) ? host.slice(0, -site.length - 1) : '';
    return (
      <Row
        key={id}
        id={id}
        icon={<Icon size={15} />}
        name={cookie.name}
        {...(subdomain ? { subdomain } : {})}
        tags={tags}
        preview={cookie.value}
        masked={mask}
        meta={meta === 'host' ? host : shortExpiry(cookie, now)}
        {...(meta === 'expiry' && expiresSoon(cookie, now) ? { metaTone: 'warn' as const } : {})}
        pinned={isCookiePinned(pins, cookie)}
        changedAt={changedAt[id]}
        copyText={cookie.value}
        onOpen={() => controller.select(id)}
        onCopied={onCopied}
      />
    );
  };
}

/** Rows rendered at once; more follow as the end of the list comes near. */
export const ROW_BATCH = 200;

/**
 * Renders long lists in batches, so a keystroke or change event costs the
 * same with 300 rows or 30,000. The batch resets only when what's shown
 * changes (search, filter, view), never on live updates, so scrolling
 * position holds.
 */
function useRowLimit(total: number) {
  const resetKey = useAppState((s) => `${s.scope}|${s.siteMode}|${s.filter}|${s.search}`);
  const [limit, setLimit] = useState(ROW_BATCH);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setLimit(ROW_BATCH);
  }
  const sentinel = useRef<HTMLLIElement>(null);
  const more = total - limit;
  useEffect(() => {
    const element = sentinel.current;
    if (!element || more <= 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((n) => n + ROW_BATCH);
      },
      { rootMargin: '400px' }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [more]);
  const moreRow =
    more > 0 ? (
      <li ref={sentinel} className="p-more">
        <button type="button" className="p-link-btn" onClick={() => setLimit((n) => n + ROW_BATCH)}>
          Show {Math.min(more, ROW_BATCH)} more of {more.toLocaleString()}
        </button>
      </li>
    ) : null;
  return { limit, moreRow };
}

export function CookieList() {
  const cookies = useAppState(selectVisibleCookies);
  const siteMode = useAppState((s) => s.siteMode);
  const row = useCookieRowProps();
  const { limit, moreRow } = useRowLimit(cookies.length);
  return (
    <ul className="p-list" aria-label="Cookies" onKeyDown={onListKeyDown}>
      {cookies.slice(0, limit).map((cookie) => row(cookie, siteMode === 'all' ? 'host' : 'expiry'))}
      {moreRow}
    </ul>
  );
}

/** More than this many sites: groups other than the current one start collapsed. */
export const AUTO_COLLAPSE_SITES = 15;

/** All sites view, grouped: one collapsible section per site. */
export function GroupedCookieList() {
  const controller = useController();
  const groups = useAppState(selectCookieGroups);
  const collapsedSites = useAppState((s) => s.collapsedSites);
  const filtering = useAppState((s) => s.search.trim() !== '' || s.filter !== 'all');
  const row = useCookieRowProps();
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const autoCollapse = groups.length > AUTO_COLLAPSE_SITES;
  // While searching or filtering every match is shown; otherwise the user's choice wins.
  const isCollapsed = (group: CookieGroup) =>
    filtering ? false : (collapsedSites[group.site] ?? (autoCollapse && !group.current));

  // One row budget across all groups (a heading counts as a row).
  const total = groups.reduce(
    (sum, group) => sum + 1 + (isCollapsed(group) ? 0 : group.cookies.length),
    0
  );
  const { limit, moreRow } = useRowLimit(total);
  let budget = limit;
  const shown: Array<{ group: CookieGroup; rows: number }> = [];
  for (const group of groups) {
    if (budget <= 0) break;
    budget -= 1;
    const rows = isCollapsed(group) ? 0 : Math.min(group.cookies.length, budget);
    budget -= rows;
    shown.push({ group, rows });
  }

  return (
    <ul className="p-groups" aria-label="Cookies by site" onKeyDown={onListKeyDown}>
      {shown.map(({ group, rows }) => {
        const collapsed = isCollapsed(group);
        const listId = `site-${group.site}`;
        const count = group.cookies.length;
        return (
          <li key={group.site} className="p-group">
            <div className="p-group-head">
              <button
                type="button"
                className="p-group-toggle"
                aria-expanded={!collapsed}
                aria-controls={collapsed ? undefined : listId}
                onClick={() => controller.setSitesCollapsed([group.site], !collapsed)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft' && !collapsed) {
                    event.preventDefault();
                    controller.setSitesCollapsed([group.site], true);
                  } else if (event.key === 'ArrowRight' && collapsed) {
                    event.preventDefault();
                    controller.setSitesCollapsed([group.site], false);
                  }
                }}
              >
                <ChevronIcon size={11} className="p-group-chev" />
                <span className="p-group-badge" aria-hidden="true">
                  {(group.site[0] ?? '?').toUpperCase()}
                </span>
                <span className="p-group-site">{group.site}</span>
                {group.current ? <span className="p-tag is-current">This tab</span> : null}
                <span className="p-spacer" />
                {group.warnings ? (
                  <span className="p-group-warn" title={`${group.warnings} with warnings`}>
                    <span className="p-dot is-warn" aria-hidden="true" />
                    {group.warnings}
                    <span className="p-visually-hidden"> with warnings</span>
                  </span>
                ) : null}
                <span className="p-group-count">
                  {filtering && count !== group.total ? `${count} of ${group.total}` : count}
                  <span className="p-visually-hidden"> {count === 1 ? 'cookie' : 'cookies'}</span>
                </span>
              </button>
              <div className="p-menu-anchor">
                <button
                  type="button"
                  className="p-icon-btn p-group-more"
                  aria-label={`Actions for ${group.site}`}
                  aria-haspopup="menu"
                  aria-expanded={menuFor === group.site}
                  onClick={() => setMenuFor(menuFor === group.site ? null : group.site)}
                >
                  <MoreIcon size={15} />
                </button>
                {menuFor === group.site ? (
                  <SiteMenu group={group} onClose={() => setMenuFor(null)} />
                ) : null}
              </div>
            </div>
            {collapsed ? null : (
              <ul className="p-list" id={listId} aria-label={`${group.site} cookies`}>
                {group.cookies.slice(0, rows).map((cookie) => row(cookie, 'expiry', group.site))}
              </ul>
            )}
          </li>
        );
      })}
      {moreRow}
    </ul>
  );
}

function SiteMenu({ group, onClose }: { group: CookieGroup; onClose(): void }) {
  const controller = useController();
  const ref = useRef<HTMLDivElement>(null);
  const count = group.cookies.length;
  const noun = count === 1 ? 'cookie' : 'cookies';

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);

  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const items: Array<{ label: string; danger?: boolean; run(): void }> = [
    {
      label: `Copy ${count} ${noun} as JSON`,
      run: run(() => void controller.exportCookies(group.cookies, 'clipboard'))
    },
    {
      label: `Export ${count} ${noun}…`,
      run: run(() => controller.open({ kind: 'export', cookies: group.cookies }))
    },
    {
      label: `Delete ${count} ${noun}…`,
      danger: true,
      run: run(() =>
        controller.open({
          kind: 'confirm-delete',
          title: `Delete ${count} ${noun} from ${group.site}?`,
          cookies: group.cookies
        })
      )
    }
  ];

  return (
    <div
      ref={ref}
      className="p-pop p-menu p-site-menu"
      role="menu"
      aria-label={`Actions for ${group.site}`}
      onKeyDown={(event) => {
        const menuItems = [
          ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
        ];
        const index = menuItems.indexOf(document.activeElement as HTMLElement);
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          ref.current?.parentElement?.querySelector<HTMLElement>('.p-group-more')?.focus();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          event.stopPropagation();
          const next =
            (index + (event.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
          menuItems[next]?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose();
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={`p-menu-item${item.danger ? ' is-danger' : ''}`}
          onClick={item.run}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function StorageList() {
  const storageChangedAt = useAppState((s) => s.storageChangedAt);
  const controller = useController();
  const entries = useAppState(selectVisibleStorage);
  const area = useAppState((s) => s.storage.area);
  const origin = useAppState((s) => s.storage.origin);
  const pins = useAppState((s) => s.storagePins);
  const mask = useAppState((s) => s.settings.mask);
  const onCopied = (label: string) =>
    controller.notify(label.replace(/^Copy/, 'Copied'), 'success');
  const { limit, moreRow } = useRowLimit(entries.length);

  return (
    <ul
      className="p-list"
      aria-label={area === 'sessionStorage' ? 'Session storage' : 'Local storage'}
      onKeyDown={onListKeyDown}
    >
      {entries.slice(0, limit).map((entry) => {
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
            changedAt={storageChangedAt[entry.key]}
            copyText={entry.value}
            onOpen={() => controller.select(entry.key)}
            onCopied={onCopied}
          />
        );
      })}
      {moreRow}
    </ul>
  );
}

export type { Cookie };
