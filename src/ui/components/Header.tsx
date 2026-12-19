import { SiteDataSwitch } from './SiteData';
import { useEffect, useRef, type RefObject } from 'react';
import {
  BrandMark,
  ClockIcon,
  EyeIcon,
  GlobeIcon,
  GroupIcon,
  SortIcon,
  EyeOffIcon,
  MoreIcon,
  SearchIcon,
  CloseIcon
} from '../../components/value/icons';
import { pendingSite, removeToken } from '../../state/query';
import {
  selectAllSites,
  selectFilterCounts,
  selectQuery,
  selectScopedCookies,
  selectSiteCount
} from '../../state/selectors';
import type { CookieFilter, Scope } from '../../state/app-state';
import { useAppState, useController } from '../app-context';
import { Menu } from './Menu';

export function TopBar() {
  const controller = useController();
  const mask = useAppState((s) => s.settings.mask);
  const menuOpen = useAppState((s) => s.overlay?.kind === 'menu');
  const unseen = useAppState((s) => (s.timeline[0]?.id ?? 0) > s.timelineSeenId);

  return (
    <header className="p-top">
      <BrandMark />
      <h1 className="p-brand">Crumble</h1>
      <button
        type="button"
        className="p-icon-btn p-activity-btn"
        aria-label={unseen ? 'Activity, new changes' : 'Activity'}
        title="Activity: cookie changes while the panel is open"
        onClick={() => controller.open({ kind: 'timeline' })}
      >
        <ClockIcon size={16} />
        {unseen ? <span className="p-activity-dot" aria-hidden="true" /> : null}
      </button>
      <button
        type="button"
        className="p-icon-btn"
        aria-pressed={mask}
        aria-label={mask ? 'Show values' : 'Mask values'}
        title={mask ? 'Show values' : 'Mask values'}
        onClick={() => controller.setMask(!mask)}
      >
        {mask ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
      </button>
      <div className="p-menu-anchor">
        <button
          type="button"
          className="p-icon-btn"
          aria-label="More actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => (menuOpen ? controller.close() : controller.open({ kind: 'menu' }))}
        >
          <MoreIcon size={17} />
        </button>
        {menuOpen ? <Menu /> : null}
      </div>
    </header>
  );
}

export function SearchField({ inputRef }: { inputRef: RefObject<HTMLInputElement | null> }) {
  const controller = useController();
  const search = useAppState((s) => s.search);
  const scope = useAppState((s) => s.scope);
  return (
    <div className="p-search-wrap">
      <label className="p-search">
        <SearchIcon size={15} />
        <input
          ref={inputRef}
          type="search"
          aria-label="Search"
          placeholder={
            scope === 'cookies'
              ? 'Search, or filter: site: type:jwt is:secure'
              : scope === 'siteData'
                ? 'Search names, keys, values and URLs'
                : 'Search, or filter: name: type:json'
          }
          aria-describedby="p-query-help"
          value={search}
          onChange={(event) => controller.setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && search) {
              event.stopPropagation();
              controller.setSearch('');
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              document.querySelector<HTMLElement>('.p-row-main')?.focus();
            }
          }}
        />
        <button
          type="button"
          className="p-kbd-btn"
          onClick={() => controller.open({ kind: 'palette' })}
          aria-label="Open command palette"
        >
          ⌘K
        </button>
      </label>
      {scope === 'siteData' ? null : <QueryBar inputRef={inputRef} />}
    </div>
  );
}

const MAX_SITE_SUGGESTIONS = 6;

/** Filter chips, problems with the query, and `site:` suggestions. */
function QueryBar({ inputRef }: { inputRef: RefObject<HTMLInputElement | null> }) {
  const controller = useController();
  const search = useAppState((s) => s.search);
  const scope = useAppState((s) => s.scope);
  const query = useAppState(selectQuery);
  const sites = useAppState(selectAllSites);
  const typing = scope === 'cookies' ? pendingSite(search) : null;
  const suggestions =
    typing === null
      ? []
      : sites
          .filter((site) => site.includes(typing) && site !== typing)
          .slice(0, MAX_SITE_SUGGESTIONS);
  const set = (next: string) => {
    controller.setSearch(next);
    inputRef.current?.focus();
  };
  const ignored = scope !== 'cookies' ? query.cookieOnly : [];
  if (!query.chips.length && !query.errors.length && !suggestions.length) return null;
  return (
    <div className="p-query" id="p-query-help">
      {suggestions.length ? (
        <div className="p-query-row" role="group" aria-label="Sites">
          {suggestions.map((site) => (
            <button
              key={site}
              type="button"
              className="p-query-suggest"
              onClick={() => set(`${search.replace(/site:[^\s"]*$/i, `site:${site}`)} `)}
            >
              {site}
            </button>
          ))}
        </div>
      ) : null}
      {query.chips.length ? (
        <ul className="p-query-row" aria-label="Filters">
          {query.chips.map((chip) => (
            <li
              key={chip.raw}
              className={`p-query-chip${chip.negated ? ' is-not' : ''}${ignored.includes(chip.raw) ? ' is-ignored' : ''}`}
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={`Remove ${chip.label}`}
                onClick={() => set(removeToken(search, chip.raw))}
              >
                <CloseIcon size={11} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {query.errors.map((error) => (
        <p key={error} className="p-query-error" role="status">
          {error}
        </p>
      ))}
      {ignored.length ? (
        <p className="p-query-note">
          {ignored.join(', ')} only {ignored.length === 1 ? 'applies' : 'apply'} to cookies.
        </p>
      ) : null}
    </div>
  );
}

const SCOPES: Array<[Scope, string]> = [
  ['cookies', 'Cookies'],
  ['localStorage', 'Local'],
  ['sessionStorage', 'Session'],
  ['siteData', 'Data']
];

export function ScopeTabs() {
  const controller = useController();
  const scope = useAppState((s) => s.scope);
  const cookieCount = useAppState((s) => selectScopedCookies(s).length);
  const storage = useAppState((s) => s.storage);
  const siteData = useAppState((s) => s.siteData);
  const countFor = (id: Scope) =>
    id === 'cookies'
      ? cookieCount
      : id === 'siteData'
        ? siteData.status === 'ready'
          ? siteData.databases.length + siteData.caches.length
          : null
        : storage.area === id && storage.status === 'ready'
          ? storage.entries.length
          : null;

  return (
    <div className="p-segment" role="tablist" aria-label="What to show">
      {SCOPES.map(([id, label]) => {
        const count = countFor(id);
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={scope === id}
            className={scope === id ? 'is-on' : ''}
            title={id === 'siteData' ? 'IndexedDB and Cache Storage (read-only)' : undefined}
            onClick={() => controller.setScope(id)}
          >
            {label}
            {count !== null ? <span className="p-count">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function SiteBar() {
  const controller = useController();
  const scope = useAppState((s) => s.scope);
  const tab = useAppState((s) => s.tab);
  const siteMode = useAppState((s) => s.siteMode);
  const origin = useAppState((s) =>
    s.scope === 'siteData' ? s.siteData.origin || s.tab.origin : s.storage.origin
  );
  const settings = useAppState((s) => s.settings);
  const siteCount = useAppState(selectSiteCount);
  const cookieCount = useAppState((s) => selectScopedCookies(s).length);
  const allSites = scope === 'cookies' && siteMode === 'all';
  // Storage belongs to an origin; show it like the cookie view (no https://),
  // keeping the scheme only when it matters (http).
  const label =
    scope !== 'cookies'
      ? (origin || tab.domain).replace(/^https:\/\//, '')
      : siteMode === 'all'
        ? 'All sites'
        : tab.domain;
  const initial = (label.replace(/^https?:\/\/(www\.)?/, '')[0] ?? '?').toUpperCase();

  return (
    <div className="p-site">
      <span className="p-site-badge" aria-hidden="true">
        {allSites ? <GlobeIcon size={12} /> : initial}
      </span>
      <span
        className={`p-site-name${allSites ? ' is-fixed' : ''}`}
        title={scope !== 'cookies' ? origin || label : label}
      >
        {label}
      </span>
      {allSites ? (
        <span
          className="p-site-meta"
          title={`${siteCount} ${siteCount === 1 ? 'site' : 'sites'} · ${cookieCount} ${cookieCount === 1 ? 'cookie' : 'cookies'}`}
        >
          {siteCount} {siteCount === 1 ? 'site' : 'sites'}
        </span>
      ) : null}
      {tab.incognito ? <span className="p-tag">Incognito</span> : null}
      <span className="p-spacer" />
      {allSites ? (
        <>
          {settings.groupBySite ? (
            <button
              type="button"
              className="p-icon-btn is-small"
              title={
                settings.siteSort === 'name'
                  ? 'Sorted A–Z. Sort by most cookies'
                  : 'Sorted by most cookies. Sort A–Z'
              }
              aria-label={
                settings.siteSort === 'name' ? 'Sort sites by most cookies' : 'Sort sites A to Z'
              }
              onClick={() =>
                controller.setSiteSort(settings.siteSort === 'name' ? 'count' : 'name')
              }
            >
              <SortIcon size={15} />
              <span className="p-icon-btn-label">
                {settings.siteSort === 'name' ? 'A–Z' : 'Most'}
              </span>
            </button>
          ) : null}
          <button
            type="button"
            className={`p-icon-btn is-small${settings.groupBySite ? ' is-on' : ''}`}
            title="Group by site"
            aria-label="Group by site"
            aria-pressed={settings.groupBySite}
            onClick={() => controller.setGroupBySite(!settings.groupBySite)}
          >
            <GroupIcon size={15} />
            <span className="p-icon-btn-label">Group</span>
          </button>
        </>
      ) : null}
      {scope === 'siteData' && tab.isWebPage ? <SiteDataSwitch /> : null}
      {scope === 'cookies' && tab.isWebPage ? (
        <button
          type="button"
          className="p-link-btn"
          onClick={() => controller.setSiteMode(siteMode === 'all' ? 'site' : 'all')}
        >
          {siteMode === 'all' ? 'This site' : 'All sites'}
        </button>
      ) : null}
    </div>
  );
}

const FILTER_HINTS: Partial<Record<CookieFilter, string>> = {
  session: 'Deleted when the browser closes',
  issues: 'Not Secure on a public site, or SameSite=None without Secure',
  partitioned: 'Third-party cookies kept separate per top-level site (CHIPS)'
};

const FILTERS: Array<[CookieFilter, string]> = [
  ['all', 'All'],
  ['pinned', 'Pinned'],
  ['session', 'Session'],
  ['issues', 'Warnings'],
  ['partitioned', 'Partitioned']
];

export function FilterChips() {
  const controller = useController();
  const filter = useAppState((s) => s.filter);
  const counts = useAppState(selectFilterCounts);
  const ref = useRef<HTMLDivElement>(null);

  // Keep the active chip visible when it changes from the keyboard/palette.
  useEffect(() => {
    ref.current?.querySelector('.is-on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [filter]);

  return (
    <div className="p-chips" ref={ref} role="group" aria-label="Filter cookies">
      {FILTERS.filter(([id]) => id === 'all' || id === filter || counts[id] > 0).map(
        ([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            className={`p-chip${filter === id ? ' is-on' : ''}`}
            onClick={() => controller.setFilter(id)}
            title={FILTER_HINTS[id]}
          >
            {id === 'issues' ? <span className="p-dot is-warn" aria-hidden="true" /> : null}
            {label}
            <span className="p-chip-count">{counts[id]}</span>
          </button>
        )
      )}
    </div>
  );
}
