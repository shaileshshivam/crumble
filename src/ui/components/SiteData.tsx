import { useEffect, useState, type ReactNode } from 'react';
import { ValueViewer } from '../../components/value/ValueViewer';
import { ChevronIcon } from '../../components/value/icons';
import {
  CACHE_PAGE,
  RECORD_PAGE,
  type CacheEntry,
  type CacheInfo,
  type CacheResponse,
  type DbInfo,
  type DbRecord,
  type DbStoreInfo
} from '../../services/site-data';
import { useAppState, useController } from '../app-context';
import { Sheet } from './Detail';

type View =
  | { kind: 'home'; tab: 'idb' | 'cache' }
  | { kind: 'store'; db: string; store: DbStoreInfo }
  | { kind: 'record'; db: string; store: string; record: DbRecord }
  | { kind: 'cache'; cache: CacheInfo }
  | { kind: 'entry'; cache: string; entry: CacheEntry };

type Load<T> =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; data: T };

/** Runs a read when its inputs change; keeps only the latest answer. */
function useRead<T>(read: () => Promise<T>, deps: unknown[]): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let current = true;
    setState({ status: 'loading' });
    read().then(
      (data) => current && setState({ status: 'ready', data }),
      (error: unknown) =>
        current &&
        setState({
          status: 'error',
          error: error instanceof Error ? error.message : 'Could not be read.'
        })
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  return [state, () => setNonce((n) => n + 1)];
}

function Status<T>({
  load,
  empty,
  children
}: {
  load: Load<T>;
  empty: (data: T) => string | null;
  children: (data: T) => ReactNode;
}) {
  if (load.status === 'loading') return <p className="p-sd-note">Reading…</p>;
  if (load.status === 'error')
    return (
      <p className="p-sd-note is-error" role="status">
        {load.error}
      </p>
    );
  const message = empty(load.data);
  return message ? <p className="p-sd-note">{message}</p> : <>{children(load.data)}</>;
}

function Item({
  title,
  sub,
  onOpen,
  mono = true
}: {
  title: string;
  sub?: string;
  onOpen(): void;
  mono?: boolean;
}) {
  return (
    <li>
      <button type="button" className="p-sd-item" onClick={onOpen}>
        <span className="p-sd-item-text">
          <span className={`p-sd-item-title${mono ? ' is-mono' : ''}`}>{title}</span>
          {sub ? <span className="p-sd-item-sub">{sub}</span> : null}
        </span>
        <ChevronIcon size={14} />
      </button>
    </li>
  );
}

function Pager({
  offset,
  size,
  total,
  onMove
}: {
  offset: number;
  size: number;
  total: number;
  onMove(offset: number): void;
}) {
  if (total <= size) return null;
  return (
    <div className="p-sd-pager">
      <span>
        {offset + 1}–{Math.min(offset + size, total)} of {total.toLocaleString()}
      </span>
      <span className="p-spacer" />
      <button
        type="button"
        className="p-btn"
        disabled={offset === 0}
        onClick={() => onMove(Math.max(0, offset - size))}
      >
        Previous
      </button>
      <button
        type="button"
        className="p-btn"
        disabled={offset + size >= total}
        onClick={() => onMove(offset + size)}
      >
        Next
      </button>
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

function Databases({ open }: { open(view: View): void }) {
  const controller = useController();
  const [load, retry] = useRead(() => controller.siteData.databases(), []);
  return (
    <Status
      load={load}
      empty={({ databases }) =>
        databases.length ? null : 'No IndexedDB databases on this page’s origin.'
      }
    >
      {({ databases }) => (
        <>
          {databases.map((db: DbInfo) => (
            <section key={db.name} className="p-rec-section" aria-label={`Database ${db.name}`}>
              <h3 className="p-rec-section-title">
                <span className="is-mono">{db.name}</span>
                <span className="p-group-count">v{db.version}</span>
              </h3>
              {db.error ? (
                <p className="p-sd-note is-error">{db.error}</p>
              ) : db.stores.length === 0 ? (
                <p className="p-sd-note">No object stores.</p>
              ) : (
                <ul className="p-sd-list">
                  {db.stores.map((store) => (
                    <Item
                      key={store.name}
                      title={store.name}
                      sub={[
                        plural(store.count, 'record'),
                        store.keyPath
                          ? `key: ${store.keyPath}`
                          : store.autoIncrement
                            ? 'auto key'
                            : 'out-of-line key',
                        store.indexes.length ? plural(store.indexes.length, 'index', 'indexes') : ''
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      onOpen={() => open({ kind: 'store', db: db.name, store })}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
          <button type="button" className="p-link-btn" onClick={retry}>
            Read again
          </button>
        </>
      )}
    </Status>
  );
}

function Records({ db, store, open }: { db: string; store: DbStoreInfo; open(view: View): void }) {
  const controller = useController();
  const [offset, setOffset] = useState(0);
  const [load] = useRead(
    () => controller.siteData.records(db, store.name, offset),
    [db, store.name, offset]
  );
  return (
    <>
      <h2 className="p-tl-heading is-mono">{store.name}</h2>
      <p className="p-sheet-sub">
        In <span className="is-mono">{db}</span>
        {store.keyPath ? ` · key path ${store.keyPath}` : ''}
      </p>
      <Status load={load} empty={({ total }) => (total ? null : 'This store is empty.')}>
        {({ total, records }) => (
          <>
            <ul className="p-sd-list" aria-label="Records">
              {records.map((record, index) => (
                <Item
                  key={`${offset + index}`}
                  title={record.key}
                  sub={record.value.length > 120 ? `${record.value.slice(0, 120)}…` : record.value}
                  onOpen={() => open({ kind: 'record', db, store: store.name, record })}
                />
              ))}
            </ul>
            <Pager offset={offset} size={RECORD_PAGE} total={total} onMove={setOffset} />
          </>
        )}
      </Status>
    </>
  );
}

function Caches({ open }: { open(view: View): void }) {
  const controller = useController();
  const [load, retry] = useRead(() => controller.siteData.caches(), []);
  return (
    <Status
      load={load}
      empty={({ caches }) => (caches.length ? null : 'No Cache Storage on this page’s origin.')}
    >
      {({ caches }) => (
        <>
          <ul className="p-sd-list" aria-label="Caches">
            {caches.map((cache: CacheInfo) => (
              <Item
                key={cache.name}
                title={cache.name}
                sub={plural(cache.count, 'entry', 'entries')}
                onOpen={() => open({ kind: 'cache', cache })}
              />
            ))}
          </ul>
          <button type="button" className="p-link-btn" onClick={retry}>
            Read again
          </button>
        </>
      )}
    </Status>
  );
}

function shortUrl(url: string, origin: string) {
  return url.startsWith(`${origin}/`) ? url.slice(origin.length) : url;
}

function CacheEntries({ cache, open }: { cache: CacheInfo; open(view: View): void }) {
  const controller = useController();
  const origin = useAppState((s) => s.tab.origin);
  const [offset, setOffset] = useState(0);
  const [load] = useRead(
    () => controller.siteData.cacheEntries(cache.name, offset),
    [cache.name, offset]
  );
  return (
    <>
      <h2 className="p-tl-heading is-mono">{cache.name}</h2>
      <p className="p-sheet-sub">Cached requests and their responses.</p>
      <Status load={load} empty={({ total }) => (total ? null : 'This cache is empty.')}>
        {({ total, entries }) => (
          <>
            <ul className="p-sd-list" aria-label="Cached requests">
              {entries.map((entry, index) => (
                <Item
                  key={`${offset + index}`}
                  title={shortUrl(entry.url, origin)}
                  {...(entry.method !== 'GET' ? { sub: entry.method } : {})}
                  onOpen={() => open({ kind: 'entry', cache: cache.name, entry })}
                />
              ))}
            </ul>
            <Pager offset={offset} size={CACHE_PAGE} total={total} onMove={setOffset} />
          </>
        )}
      </Status>
    </>
  );
}

function CachedResponse({ cache, entry }: { cache: string; entry: CacheEntry }) {
  const controller = useController();
  const [load] = useRead(
    () => controller.siteData.cacheResponse(cache, entry),
    [cache, entry.url, entry.method]
  );
  return (
    <>
      <h2 className="p-tl-heading p-sd-url">{entry.url}</h2>
      <p className="p-sheet-sub">
        {entry.method} · in <span className="is-mono">{cache}</span>
      </p>
      <Status<CacheResponse> load={load} empty={() => null}>
        {(response) => (
          <>
            <dl className="p-sd-props">
              <div className="p-sd-prop">
                <dt>Status</dt>
                <dd>
                  {response.status} {response.statusText}
                  {response.type !== 'basic' ? ` · ${response.type}` : ''}
                </dd>
              </div>
              {response.headers.map(([name, value]) => (
                <div key={name} className="p-sd-prop">
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <h3 className="p-rec-section-title">Body</h3>
            {response.bodyNote ? <p className="p-sd-note">{response.bodyNote}</p> : null}
            {response.body !== null ? <ValueViewer name="body" raw={response.body} /> : null}
          </>
        )}
      </Status>
    </>
  );
}

export function SiteDataSheet() {
  const controller = useController();
  const origin = useAppState((s) => s.tab.origin);
  const [stack, setStack] = useState<View[]>([{ kind: 'home', tab: 'idb' }]);
  const view = stack[stack.length - 1]!;
  const open = (next: View) => setStack((s) => [...s, next]);
  const back = () => (stack.length > 1 ? setStack((s) => s.slice(0, -1)) : controller.close());

  let body: ReactNode;
  switch (view.kind) {
    case 'home':
      body = (
        <>
          <h2 className="p-tl-heading">Site data</h2>
          <p className="p-sheet-sub">
            IndexedDB and Cache Storage of {origin || 'this page'}. Read-only.
          </p>
          <div className="p-segment is-small p-sd-tabs" role="tablist" aria-label="Kind of data">
            {(
              [
                ['idb', 'IndexedDB'],
                ['cache', 'Cache Storage']
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={view.tab === tab}
                className={view.tab === tab ? 'is-on' : ''}
                onClick={() => setStack([{ kind: 'home', tab }])}
              >
                {label}
              </button>
            ))}
          </div>
          {view.tab === 'idb' ? <Databases open={open} /> : <Caches open={open} />}
        </>
      );
      break;
    case 'store':
      body = <Records db={view.db} store={view.store} open={open} />;
      break;
    case 'record':
      body = (
        <>
          <h2 className="p-tl-heading is-mono">{view.record.key}</h2>
          <p className="p-sheet-sub">
            <span className="is-mono">
              {view.db} › {view.store}
            </span>
          </p>
          {view.record.truncated ? (
            <p className="p-sd-note">Showing the first 256 KB of this record.</p>
          ) : null}
          <ValueViewer name={view.record.key} raw={view.record.value} />
        </>
      );
      break;
    case 'cache':
      body = <CacheEntries cache={view.cache} open={open} />;
      break;
    case 'entry':
      body = <CachedResponse cache={view.cache} entry={view.entry} />;
      break;
  }

  return (
    <Sheet
      label="Site data"
      backLabel="Back"
      onBack={back}
      footer={<span className="p-foot-hint">Read-only. Top frame only.</span>}
    >
      {body}
    </Sheet>
  );
}
