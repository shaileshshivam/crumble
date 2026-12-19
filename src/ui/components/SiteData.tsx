import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Breakable } from '../../components/value/Breakable';
import { CopyButton } from '../../components/value/CopyButton';
import { ValueViewer } from '../../components/value/ValueViewer';
import {
  ArchiveIcon,
  BackIcon,
  ChevronIcon,
  DocIcon,
  GlobeIcon,
  KindIcons,
  SearchIcon,
  TableIcon
} from '../../components/value/icons';
import { MAX_TEXT } from '../../services/site-data';
import type {
  CacheEntry,
  CacheInfo,
  CacheResponse,
  DbInfo,
  DbRecord,
  DbRecordValue,
  DbStoreInfo
} from '../../services/site-data';
import type { SiteDataStep } from '../../state/app-state';
import { useAppState, useController } from '../app-context';
import { copyText } from '../../lib/clipboard';
import { formatBytes } from '../format';
import { Sheet } from './Detail';
import { onListKeyDown } from './list-keys';
import { EmptyState, ErrorState, ListSkeleton } from './Status';

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

const notify = (controller: ReturnType<typeof useController>) => (label: string) =>
  controller.notify(label.replace(/^Copy\b/, 'Copied'), 'success');

/** The search box, settled: list reads wait until typing pauses. */
function useSettledSearch(delay = 250): string {
  const search = useAppState((s) => s.search);
  const [settled, setSettled] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(search.trim()), search ? delay : 0);
    return () => clearTimeout(timer);
  }, [search, delay]);
  return settled;
}

type Load<T> =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; data: T };

const message = (error: unknown) => (error instanceof Error ? error.message : 'Could not be read.');

/** Runs a read when its inputs change; keeps only the latest answer. */
function useRead<T>(read: () => Promise<T>, deps: unknown[]): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  useEffect(() => {
    let current = true;
    setState({ status: 'loading' });
    read().then(
      (data) => current && setState({ status: 'ready', data }),
      (error: unknown) => current && setState({ status: 'error', error: message(error) })
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** A search in quotes, unless it already has its own. */
const quoted = (query: string) => (/["“”]/.test(query) ? query : `“${query}”`);

interface Page<T> {
  items: T[];
  more: boolean;
  /** Where the next page starts, when it isn't simply the number loaded. */
  next?: number;
}

interface PagedState<T, M> {
  status: 'loading' | 'ready' | 'error';
  items: T[];
  more: boolean;
  meta: M | null;
  error: string;
  loadingMore: boolean;
}

/**
 * A list read in pages: the first page when the inputs change, the next
 * one on "Load more". Answers to older inputs are dropped.
 */
function usePaged<T, M>(read: (offset: number) => Promise<Page<T> & { meta: M }>, deps: unknown[]) {
  const [state, setState] = useState<PagedState<T, M>>({
    status: 'loading',
    items: [],
    more: false,
    meta: null,
    error: '',
    loadingMore: false
  });
  const seq = useRef(0);
  const latest = useRef({ read, count: 0, next: undefined as number | undefined, busy: false });
  useEffect(() => {
    latest.current.read = read;
    latest.current.count = state.items.length;
  });

  useEffect(() => {
    const mine = ++seq.current;
    latest.current.busy = false;
    setState((s) => ({ ...s, status: 'loading', loadingMore: false }));
    read(0).then(
      (page) => {
        if (mine !== seq.current) return;
        latest.current.next = page.next;
        setState({
          status: 'ready',
          items: page.items,
          more: page.more,
          meta: page.meta,
          error: '',
          loadingMore: false
        });
      },
      (error: unknown) =>
        mine === seq.current &&
        setState({
          status: 'error',
          items: [],
          more: false,
          meta: null,
          error: message(error),
          loadingMore: false
        })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const loadMore = useCallback(() => {
    if (latest.current.busy) return;
    latest.current.busy = true;
    const mine = seq.current;
    setState((s) => ({ ...s, loadingMore: true, error: '' }));
    latest.current.read(latest.current.next ?? latest.current.count).then(
      (page) => {
        if (mine !== seq.current) return;
        latest.current.busy = false;
        latest.current.next = page.next;
        setState((now) => ({
          ...now,
          items: [...now.items, ...page.items],
          more: page.more,
          meta: page.meta,
          loadingMore: false
        }));
      },
      (error: unknown) => {
        if (mine !== seq.current) return;
        latest.current.busy = false;
        // Keep the button: the error shows beside it, and a click tries again.
        setState((now) => ({ ...now, loadingMore: false, error: message(error) }));
      }
    );
  }, []);

  return { ...state, loadMore };
}

// ── rows ─────────────────────────────────────────────────────

function DataRow({
  icon,
  kind,
  title,
  sub,
  meta,
  mono = true,
  subMono = true,
  empty = false,
  label,
  onOpen
}: {
  icon: ReactNode;
  kind: 'db' | 'store' | 'record' | 'cache' | 'request';
  title: ReactNode;
  sub?: ReactNode;
  meta?: ReactNode;
  mono?: boolean;
  /** The second line is code (a value) rather than a description. */
  subMono?: boolean;
  /** Nothing inside: drawn quieter. */
  empty?: boolean;
  label: string;
  onOpen(): void;
}) {
  return (
    <li className={`p-row p-sd-row${empty ? ' is-empty' : ''}`}>
      <button type="button" className="p-row-main" onClick={onOpen} aria-label={label}>
        <span className="p-row-icon" data-kind={kind} aria-hidden="true">
          {icon}
        </span>
        <span className="p-row-text">
          <span className="p-row-title">
            <span className={`p-row-name${mono ? ' is-mono' : ''}`}>{title}</span>
          </span>
          {sub ? <span className={`p-row-preview${subMono ? '' : ' is-sans'}`}>{sub}</span> : null}
        </span>
        {meta ? <span className="p-row-meta">{meta}</span> : null}
        <ChevronIcon size={13} className="p-sd-chev" />
      </button>
    </li>
  );
}

function MoreButton({
  shown,
  total,
  noun,
  loading,
  error,
  label,
  onMore
}: {
  shown: number;
  total: number | null;
  noun: string;
  loading: boolean;
  error: string;
  /** Overrides the button text (e.g. a search that continues). */
  label?: string;
  onMore(): void;
}) {
  return (
    <li className="p-more">
      {error ? (
        <p className="p-sd-note is-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="p-btn is-small" disabled={loading} onClick={onMore}>
        {loading
          ? 'Reading…'
          : error
            ? 'Try again'
            : (label ??
              (total !== null
                ? `Load more · ${shown.toLocaleString()} of ${plural(total, noun)}`
                : 'Load more'))}
      </button>
    </li>
  );
}

/** The title block of a store or cache, with the way back. */
function LevelHead({
  back,
  icon,
  title,
  meta
}: {
  back: string;
  icon: ReactNode;
  title: string;
  meta: ReactNode;
}) {
  const controller = useController();
  return (
    <div className="p-sd-head">
      <button type="button" className="p-sd-up" onClick={() => controller.siteData.back(0)}>
        <BackIcon size={14} />
        {back}
      </button>
      <div className="p-sd-title">
        <span className="p-sd-title-icon" aria-hidden="true">
          {icon}
        </span>
        <h2 className="p-sd-name" title={title}>
          <Breakable text={title} />
        </h2>
      </div>
      <p className="p-sd-meta">{meta}</p>
    </div>
  );
}

// ── overview ─────────────────────────────────────────────────

function matches(text: string, query: string) {
  return text.toLowerCase().includes(query);
}

/** IndexedDB or Cache Storage, beside the site name. */
export function SiteDataSwitch() {
  const controller = useController();
  const siteData = useAppState((s) => s.siteData);
  const list = siteData.path.find((step) => step.kind === 'store' || step.kind === 'cache');
  const active = list ? (list.kind === 'store' ? 'idb' : 'cache') : siteData.kind;
  const ready = siteData.status === 'ready';
  const options = [
    ['idb', 'IndexedDB', siteData.databases.length, siteData.dbError],
    ['cache', 'Cache', siteData.caches.length, siteData.cacheError]
  ] as const;
  return (
    <div className="p-segment is-small p-sd-switch" role="radiogroup" aria-label="Site data">
      {options.map(([kind, label, count, error]) => (
        <button
          key={kind}
          type="button"
          role="radio"
          aria-checked={active === kind}
          className={active === kind ? 'is-on' : ''}
          title={kind === 'idb' ? 'IndexedDB databases' : 'Cache Storage'}
          onClick={() => controller.siteData.setKind(kind)}
        >
          {label}
          {ready && !error ? <span className="p-count">{count}</span> : null}
        </button>
      ))}
    </div>
  );
}

function Overview() {
  const controller = useController();
  const siteData = useAppState((s) => s.siteData);
  const search = useAppState((s) => s.search.trim().toLowerCase());
  const open = (step: SiteDataStep) => controller.siteData.open(step);

  const databases = search
    ? siteData.databases
        .map((db) =>
          matches(db.name, search)
            ? db
            : { ...db, stores: db.stores.filter((store) => matches(store.name, search)) }
        )
        .filter((db) => matches(db.name, search) || db.stores.length > 0)
    : siteData.databases;
  const caches = search
    ? siteData.caches.filter((cache) => matches(cache.name, search))
    : siteData.caches;
  const isIdb = siteData.kind === 'idb';
  const shown = isIdb ? databases.length : caches.length;
  const elsewhere = isIdb ? caches.length : databases.length;

  if (search && shown === 0) {
    return (
      <EmptyState
        icon={<SearchIcon size={20} />}
        title="Nothing matches"
        text={`No ${isIdb ? 'database or store' : 'cache'} name contains “${search}”. Open a store or cache to search inside it.`}
        action={
          elsewhere
            ? {
                label: `Show ${elsewhere} in ${isIdb ? 'Cache Storage' : 'IndexedDB'}`,
                run: () => controller.siteData.setKind(isIdb ? 'cache' : 'idb')
              }
            : { label: 'Clear search', run: () => controller.setSearch('') }
        }
      />
    );
  }

  const storeCount = siteData.databases.reduce((n, db) => n + db.stores.length, 0);

  return isIdb ? (
    <section className="p-sd" aria-label="IndexedDB" onKeyDown={onListKeyDown}>
      {siteData.dbError ? (
        <ErrorState
          title="Couldn’t read IndexedDB"
          text={siteData.dbError}
          onRetry={() => void controller.siteData.load()}
        />
      ) : databases.length === 0 ? (
        <EmptyState
          icon={<KindIcons.storage size={20} />}
          title="No databases"
          text="This site keeps nothing in IndexedDB."
        />
      ) : (
        <>
          <p className="p-sd-summary">
            {plural(siteData.databases.length, 'database')} · {plural(storeCount, 'store')}
            {search ? ` · ${plural(databases.length, 'match', 'matches')}` : ''}
          </p>
          {databases.map((db: DbInfo) => (
            <div key={db.name} className="p-sd-db">
              <div className="p-sd-db-head">
                <KindIcons.storage size={13} />
                <span className="p-sd-db-name" title={db.name}>
                  {db.name}
                </span>
                <span className="p-sd-db-version" title="Database version">
                  v{db.version}
                </span>
              </div>
              {db.error ? (
                <p className="p-sd-note is-error">{db.error}</p>
              ) : db.stores.length === 0 ? (
                <p className="p-sd-note">No object stores.</p>
              ) : (
                <ul className="p-list">
                  {db.stores.map((store) => (
                    <DataRow
                      key={store.name}
                      kind="store"
                      icon={<TableIcon size={15} />}
                      title={store.name}
                      label={`${store.name}, ${plural(store.count, 'record')}`}
                      sub={storeSummary(store)}
                      subMono={false}
                      meta={store.count ? store.count.toLocaleString() : 'Empty'}
                      empty={store.count === 0}
                      onOpen={() => open({ kind: 'store', db: db.name, store })}
                    />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  ) : (
    <section className="p-sd" aria-label="Cache Storage" onKeyDown={onListKeyDown}>
      {siteData.cacheError ? (
        <EmptyState
          icon={<ArchiveIcon size={20} />}
          title="No Cache Storage here"
          text={siteData.cacheError}
        />
      ) : caches.length === 0 ? (
        <EmptyState
          icon={<ArchiveIcon size={20} />}
          title="No caches"
          text="This site keeps nothing in Cache Storage."
        />
      ) : (
        <>
          <p className="p-sd-summary">
            {plural(siteData.caches.length, 'cache')} ·{' '}
            {plural(
              siteData.caches.reduce((n, cache) => n + cache.count, 0),
              'request'
            )}
            {search ? ` · ${plural(caches.length, 'match', 'matches')}` : ''}
          </p>
          <ul className="p-list">
            {caches.map((cache: CacheInfo) => (
              <DataRow
                key={cache.name}
                kind="cache"
                icon={<ArchiveIcon size={15} />}
                title={cache.name}
                label={`${cache.name}, ${plural(cache.count, 'request')}`}
                sub={plural(cache.count, 'cached request')}
                subMono={false}
                meta={cache.count ? cache.count.toLocaleString() : 'Empty'}
                empty={cache.count === 0}
                onOpen={() => open({ kind: 'cache', cache })}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function storeSummary(store: DbStoreInfo) {
  return [
    store.keyPath ? `key ${store.keyPath}` : store.autoIncrement ? 'auto key' : 'own keys',
    store.indexes.length ? plural(store.indexes.length, 'index', 'indexes') : ''
  ]
    .filter(Boolean)
    .join(' · ');
}

// ── a store's records ────────────────────────────────────────

function Records({ db, store }: { db: string; store: DbStoreInfo }) {
  const controller = useController();
  const revision = useAppState((s) => s.siteData.revision);
  const query = useSettledSearch();
  const list = usePaged(
    async (offset) => {
      const page = await controller.siteData.records(db, store.name, offset, query);
      return {
        items: page.records,
        more: page.more,
        next: page.next,
        meta: { total: page.total, partial: page.partial, searchedTo: page.next }
      };
    },
    [db, store.name, query, revision]
  );
  const total = list.meta?.total ?? store.count;

  return (
    <div className="p-sd" onKeyDown={onListKeyDown}>
      <LevelHead
        back="IndexedDB"
        icon={<TableIcon size={16} />}
        title={store.name}
        meta={
          <>
            <span className="is-mono">{db}</span> · {plural(total, 'record')} ·{' '}
            {storeSummary(store)}
          </>
        }
      />
      {list.status === 'loading' ? (
        <ListSkeleton />
      ) : list.status === 'error' ? (
        <ErrorState compact text={list.error} onRetry={() => void controller.siteData.load()} />
      ) : list.items.length === 0 ? (
        query ? (
          <EmptyState
            compact
            icon={<SearchIcon size={20} />}
            title={list.more ? 'No matches yet' : 'No records match'}
            text={
              list.more
                ? `None of the first ${(list.meta?.searchedTo ?? 0).toLocaleString()} of ${plural(total, 'record')} contains ${quoted(query)}.`
                : `No key or value contains ${quoted(query)}.`
            }
            action={
              list.more
                ? {
                    label: list.loadingMore ? 'Searching…' : 'Search further',
                    run: list.loadMore
                  }
                : { label: 'Clear search', run: () => controller.setSearch('') }
            }
          />
        ) : (
          <EmptyState
            compact
            icon={<TableIcon size={20} />}
            title="Empty store"
            text="This store has no records."
          />
        )
      ) : (
        <>
          {query ? (
            <p className="p-sd-note">
              Records whose key or value contains {quoted(query)}
              {list.more
                ? `, searched ${(list.meta?.searchedTo ?? 0).toLocaleString()} of ${total.toLocaleString()} so far`
                : ''}
              .
            </p>
          ) : null}
          <ul className="p-list" aria-label="Records">
            {list.items.map((record) => (
              <RecordRow key={record.position} db={db} store={store} record={record} />
            ))}
            {list.more ? (
              <MoreButton
                shown={list.items.length}
                total={query ? null : total}
                noun="record"
                loading={list.loadingMore}
                error={list.error}
                {...(query && list.meta?.partial ? { label: 'Search further' } : {})}
                onMore={list.loadMore}
              />
            ) : null}
          </ul>
        </>
      )}
    </div>
  );
}

function RecordRow({ db, store, record }: { db: string; store: DbStoreInfo; record: DbRecord }) {
  const controller = useController();
  return (
    <DataRow
      kind="record"
      icon={<DocIcon size={15} />}
      title={record.key || '(empty key)'}
      label={`Record ${record.key}`}
      sub={record.preview || '(empty)'}
      meta={formatBytes(record.size)}
      onOpen={() => controller.siteData.open({ kind: 'record', db, store, record })}
    />
  );
}

// ── a cache's requests ───────────────────────────────────────

function splitUrl(url: string, origin: string): { path: string; host: string } {
  try {
    const parsed = new URL(url);
    return {
      path: `${parsed.pathname}${parsed.search}${parsed.hash}` || '/',
      host: parsed.origin === origin ? '' : parsed.host
    };
  } catch {
    return { path: url, host: '' };
  }
}

function CacheEntries({ cache }: { cache: CacheInfo }) {
  const controller = useController();
  const origin = useAppState((s) => s.siteData.origin);
  const revision = useAppState((s) => s.siteData.revision);
  const query = useSettledSearch();
  const list = usePaged(
    async (offset) => {
      const page = await controller.siteData.cacheEntries(cache.name, offset, query);
      return {
        items: page.entries,
        more: offset + page.entries.length < page.matched,
        meta: { total: page.total, matched: page.matched }
      };
    },
    [cache.name, query, revision]
  );
  const total = list.meta?.total ?? cache.count;

  return (
    <div className="p-sd" onKeyDown={onListKeyDown}>
      <LevelHead
        back="Cache Storage"
        icon={<ArchiveIcon size={16} />}
        title={cache.name}
        meta={`Cache Storage · ${plural(total, 'request')}`}
      />
      {list.status === 'loading' ? (
        <ListSkeleton />
      ) : list.status === 'error' ? (
        <ErrorState compact text={list.error} onRetry={() => void controller.siteData.load()} />
      ) : list.items.length === 0 ? (
        query ? (
          <EmptyState
            compact
            icon={<SearchIcon size={20} />}
            title="No requests match"
            text={`No cached URL contains ${quoted(query)}.`}
            action={{ label: 'Clear search', run: () => controller.setSearch('') }}
          />
        ) : (
          <EmptyState
            compact
            icon={<ArchiveIcon size={20} />}
            title="Empty cache"
            text="Nothing is cached here."
          />
        )
      ) : (
        <>
          {query ? (
            <p className="p-sd-note">
              {plural(list.meta?.matched ?? 0, 'URL')} containing {quoted(query)}.
            </p>
          ) : null}
          <ul className="p-list" aria-label="Cached requests">
            {list.items.map((entry, index) => {
              const { path, host } = splitUrl(entry.url, origin);
              return (
                <DataRow
                  key={`${index}:${entry.method}:${entry.url}`}
                  kind="request"
                  icon={<GlobeIcon size={15} />}
                  title={path}
                  label={`${entry.method} ${entry.url}`}
                  {...(host ? { sub: host } : {})}
                  {...(entry.method !== 'GET'
                    ? { meta: <span className="p-tag">{entry.method}</span> }
                    : {})}
                  onOpen={() => controller.siteData.open({ kind: 'entry', cache, entry })}
                />
              );
            })}
            {list.more ? (
              <MoreButton
                shown={list.items.length}
                total={query ? (list.meta?.matched ?? null) : total}
                noun="request"
                loading={list.loadingMore}
                error={list.error}
                onMore={list.loadMore}
              />
            ) : null}
          </ul>
        </>
      )}
    </div>
  );
}

// ── the tab's body and its detail sheets ─────────────────────

/** The Data tab: an overview, then a store's records or a cache's requests. */
export function SiteDataBody() {
  const controller = useController();
  const siteData = useAppState((s) => s.siteData);
  const tab = useAppState((s) => s.tab);
  const access = useAppState((s) => s.access);

  if (!tab.isWebPage) {
    return (
      <EmptyState
        icon={<GlobeIcon size={20} />}
        title="Not a website"
        text="Browser pages don’t keep IndexedDB or Cache Storage."
      />
    );
  }
  // The access banner above explains what's missing.
  if (access && !access.site) return null;
  if (siteData.status === 'idle' || siteData.status === 'loading') return <ListSkeleton />;
  if (siteData.status === 'error') {
    return (
      <ErrorState
        title="Couldn’t read site data"
        text={siteData.dbError ?? 'Site data could not be read.'}
        onRetry={() => void controller.siteData.load()}
      />
    );
  }

  // The list under an open record or response stays where it was.
  const list = siteData.path
    .filter((step) => step.kind === 'store' || step.kind === 'cache')
    .at(-1);
  if (list?.kind === 'store')
    return <Records key={list.db + list.store.name} db={list.db} store={list.store} />;
  if (list?.kind === 'cache') return <CacheEntries key={list.cache.name} cache={list.cache} />;
  return <Overview />;
}

/** A record or a cached response, over the list it came from. */
export function SiteDataDetail() {
  const step = useAppState((s) => s.siteData.path.at(-1));
  if (step?.kind === 'record') return <RecordSheet {...step} />;
  if (step?.kind === 'entry') return <ResponseSheet {...step} />;
  return null;
}

function RecordSheet({ db, store, record }: { db: string; store: DbStoreInfo; record: DbRecord }) {
  const controller = useController();
  const revision = useAppState((s) => s.siteData.revision);
  const load = useRead<DbRecordValue>(
    () => controller.siteData.record(db, store.name, record),
    [db, store.name, record.position, record.key, revision]
  );
  const onCopied = notify(controller);
  return (
    <Sheet
      label="Record"
      backLabel={store.name}
      onBack={() => controller.siteData.back()}
      footer={
        <>
          <button
            type="button"
            className="p-btn is-primary is-grow"
            disabled={load.status !== 'ready'}
            onClick={async () =>
              load.status === 'ready' &&
              (await copyText(load.data.value)) &&
              onCopied(load.data.truncated ? 'Copied the first 256 KB' : 'Copied value')
            }
          >
            {load.status === 'ready' && load.data.truncated ? 'Copy first 256 KB' : 'Copy value'}
          </button>
          <span className="p-foot-hint">Read-only</span>
        </>
      }
    >
      <div className="p-sd-detail-head">
        <h2 className="p-sd-key" title={record.key}>
          <Breakable text={record.key || '(empty key)'} />
        </h2>
        <CopyButton text={record.key} label="Copy key" onCopied={onCopied} />
      </div>
      <p className="p-sheet-sub">
        <span className="is-mono">{db}</span> › <span className="is-mono">{store.name}</span>
        {store.keyPath ? ` · key ${store.keyPath}` : ''}
      </p>
      {load.status === 'loading' ? (
        <p className="p-sd-note">Reading…</p>
      ) : load.status === 'error' ? (
        <p className="p-sd-note is-error" role="status">
          {load.error}
        </p>
      ) : (
        <>
          {load.data.truncated ? (
            <p className="p-sd-note">
              A large record: showing the first 256 KB of {load.data.length.toLocaleString()}{' '}
              characters.
            </p>
          ) : null}
          <ValueViewer name={record.key} raw={load.data.value} decodeLimit={MAX_TEXT} />
        </>
      )}
    </Sheet>
  );
}

function statusTone(status: number) {
  if (status === 0) return '';
  if (status < 300) return ' is-good';
  if (status < 400) return '';
  return ' is-warn';
}

function ResponseSheet({ cache, entry }: { cache: CacheInfo; entry: CacheEntry }) {
  const controller = useController();
  const origin = useAppState((s) => s.siteData.origin);
  const revision = useAppState((s) => s.siteData.revision);
  const load = useRead<CacheResponse>(
    () => controller.siteData.cacheResponse(cache.name, entry),
    [cache.name, entry.url, entry.method, revision]
  );
  const onCopied = notify(controller);
  const { path, host } = splitUrl(entry.url, origin);
  return (
    <Sheet
      label="Cached response"
      backLabel={cache.name}
      onBack={() => controller.siteData.back()}
      footer={
        <>
          <button
            type="button"
            className="p-btn is-primary is-grow"
            disabled={load.status !== 'ready' || load.data.body === null}
            onClick={async () =>
              load.status === 'ready' &&
              load.data.body !== null &&
              (await copyText(load.data.body)) &&
              onCopied('Copied body')
            }
          >
            Copy body
          </button>
          <button
            type="button"
            className="p-btn"
            onClick={async () => (await copyText(entry.url)) && onCopied('Copied URL')}
          >
            Copy URL
          </button>
        </>
      }
    >
      <div className="p-sd-detail-head">
        <h2 className="p-sd-key" title={entry.url}>
          <Breakable text={path} />
        </h2>
      </div>
      <p className="p-sheet-sub">
        {entry.method} · {host || origin.replace(/^https:\/\//, '')} · in{' '}
        <span className="is-mono">{cache.name}</span>
      </p>
      {load.status === 'loading' ? (
        <p className="p-sd-note">Reading…</p>
      ) : load.status === 'error' ? (
        <p className="p-sd-note is-error" role="status">
          {load.error}
        </p>
      ) : (
        <>
          <div className="p-sd-status">
            <span className={`p-tag${statusTone(load.data.status)}`}>
              {load.data.status === 0 ? 'Opaque' : load.data.status} {load.data.statusText}
            </span>
            {load.data.type !== 'basic' && load.data.status !== 0 ? (
              <span className="p-tag">{load.data.type}</span>
            ) : null}
            {load.data.bodySize !== null ? (
              <span className="p-sd-size">{formatBytes(load.data.bodySize)}</span>
            ) : null}
          </div>
          {load.data.headers.length ? (
            <section className="p-sd-block" aria-label="Headers">
              <h3 className="p-sd-block-title">
                Headers <span className="p-sd-section-count">{load.data.headers.length}</span>
              </h3>
              <dl className="p-sd-props">
                {load.data.headers.map(([name, value]) => (
                  <div key={name} className="p-sd-prop">
                    <dt>{name}</dt>
                    <dd>
                      <Breakable text={value} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
          <section className="p-sd-block" aria-label="Body">
            <h3 className="p-sd-block-title">Body</h3>
            {load.data.bodyNote ? <p className="p-sd-note">{load.data.bodyNote}</p> : null}
            {load.data.body !== null ? (
              <ValueViewer name="body" raw={load.data.body} decodeLimit={MAX_TEXT} />
            ) : load.data.body === null && !load.data.bodyNote ? (
              <p className="p-sd-note">No body.</p>
            ) : null}
          </section>
        </>
      )}
    </Sheet>
  );
}
