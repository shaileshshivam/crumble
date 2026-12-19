/**
 * Read-only views of a page's IndexedDB and Cache Storage, read on demand
 * from the inspected tab's top frame (the extension's isolated world shares
 * both with the page's origin). Nothing is written, and opening a database
 * never creates or upgrades it.
 */

export const RECORD_PAGE = 50;
export const CACHE_PAGE = 100;
/** A record search reads at most this many records. */
export const SCAN_LIMIT = 10_000;
/** Characters of a value shown in a list row. */
export const PREVIEW_CHARS = 160;
/** Longest value text returned for one record or body. */
export const MAX_TEXT = 256 * 1024;

export interface DbStoreInfo {
  name: string;
  keyPath: string | null;
  autoIncrement: boolean;
  indexes: string[];
  count: number;
}

export interface DbInfo {
  name: string;
  version: number;
  stores: DbStoreInfo[];
  error?: string;
}

export interface DbRecord {
  /** Place in the store, in key order: reads the whole record later. */
  position: number;
  /** Key, as display text. */
  key: string;
  /** The start of the value, on one line, for lists. */
  preview: string;
  /** Length of the whole value text, in characters. */
  length: number;
}

/** One record's whole value (up to MAX_TEXT). */
export interface DbRecordValue {
  key: string;
  /** Value as JSON text, with non-JSON types described. */
  value: string;
  truncated: boolean;
  length: number;
}

export interface RecordPage {
  /** Records in the store. */
  total: number;
  records: DbRecord[];
  /** More records (or matches) after this page. */
  more: boolean;
  /** A search stopped before the end of a very large store. */
  partial: boolean;
}

export interface CacheInfo {
  name: string;
  count: number;
}

export interface CacheEntry {
  url: string;
  method: string;
}

export interface CacheEntryPage {
  /** Requests in the cache. */
  total: number;
  /** Requests matching the search (total without one). */
  matched: number;
  entries: CacheEntry[];
}

export interface CacheResponse {
  status: number;
  statusText: string;
  type: string;
  headers: Array<[string, string]>;
  /** Text body, when it's text and small enough. */
  body: string | null;
  bodyNote: string;
  /** Length of the whole body text, when it was read. */
  bodyLength: number | null;
}

export type SiteDataOp =
  | { op: 'databases' }
  | {
      op: 'records';
      db: string;
      store: string;
      offset: number;
      limit: number;
      /** Lower-case text to find in keys and values; empty for all. */
      query: string;
      scanLimit: number;
      previewChars: number;
    }
  | { op: 'record'; db: string; store: string; position: number; key: string }
  | { op: 'caches' }
  | { op: 'cache-entries'; cache: string; offset: number; limit: number; query: string }
  | { op: 'cache-response'; cache: string; url: string; method: string };

export type SiteDataResult =
  | { ok: true; origin: string; data: unknown }
  | { ok: false; origin: string; error: string };

/**
 * Runs inside the page. Must be self-contained: it's serialized and
 * injected, so it can't use anything outside its own body.
 */
export async function siteDataOperation(
  operation: SiteDataOp,
  maxText: number
): Promise<SiteDataResult> {
  const origin = location.origin;

  /** JSON text for any structured-clone value; other types described. */
  const toText = (value: unknown): { text: string; truncated: boolean; length: number } => {
    const seen = new WeakSet<object>();
    const describe = (input: unknown, depth: number): unknown => {
      if (input === undefined) return '[undefined]';
      if (input === null || typeof input === 'boolean' || typeof input === 'string') return input;
      if (typeof input === 'number') return Number.isFinite(input) ? input : String(input);
      if (typeof input === 'bigint') return `${input}n`;
      if (typeof input !== 'object') return String(input);
      if (seen.has(input)) return '[circular]';
      if (depth > 30) return '[too deep]';
      seen.add(input);
      if (input instanceof Date) return input.toISOString();
      if (input instanceof RegExp) return String(input);
      if (typeof Blob !== 'undefined' && input instanceof Blob)
        return `[${input instanceof File ? `File ${input.name}` : 'Blob'} ${input.type || 'no type'}, ${input.size} bytes]`;
      if (input instanceof ArrayBuffer) return `[ArrayBuffer ${input.byteLength} bytes]`;
      if (ArrayBuffer.isView(input)) return `[${input.constructor.name} ${input.byteLength} bytes]`;
      if (input instanceof Map)
        return Object.fromEntries(
          [...input].map(([k, v]) => [
            typeof k === 'string' ? k : JSON.stringify(describe(k, depth + 1)),
            describe(v, depth + 1)
          ])
        );
      if (input instanceof Set) return [...input].map((v) => describe(v, depth + 1));
      if (Array.isArray(input)) return input.map((v) => describe(v, depth + 1));
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input)) out[k] = describe(v, depth + 1);
      return out;
    };
    const described = describe(value, 0);
    const text = typeof described === 'string' ? described : JSON.stringify(described);
    return text.length > maxText
      ? { text: text.slice(0, maxText), truncated: true, length: text.length }
      : { text, truncated: false, length: text.length };
  };

  const request = <T>(req: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
    });

  /** Opens an existing database without creating or upgrading it. */
  const openExisting = (name: string) =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onupgradeneeded = () => {
        // It didn't exist (removed meanwhile): don't leave an empty one behind.
        req.transaction?.abort();
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error(`“${name}” could not be opened.`));
      req.onblocked = () => reject(new Error(`“${name}” is busy upgrading.`));
    });

  const message = (error: unknown) =>
    error && typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : String(error);

  try {
    switch (operation.op) {
      case 'databases': {
        if (typeof indexedDB === 'undefined' || !indexedDB.databases)
          return { ok: false, origin, error: 'IndexedDB isn’t available on this page.' };
        const list = await indexedDB.databases();
        const out: DbInfo[] = [];
        for (const info of list) {
          if (!info.name) continue;
          try {
            const db = await openExisting(info.name);
            try {
              const names = [...db.objectStoreNames];
              const stores: DbStoreInfo[] = [];
              if (names.length) {
                const tx = db.transaction(names, 'readonly');
                for (const name of names) {
                  const store = tx.objectStore(name);
                  stores.push({
                    name,
                    keyPath: Array.isArray(store.keyPath)
                      ? store.keyPath.join(', ')
                      : (store.keyPath ?? null),
                    autoIncrement: store.autoIncrement,
                    indexes: [...store.indexNames],
                    count: await request(store.count())
                  });
                }
              }
              out.push({ name: info.name, version: db.version, stores });
            } finally {
              db.close();
            }
          } catch (error) {
            out.push({
              name: info.name,
              version: info.version ?? 0,
              stores: [],
              error: message(error)
            });
          }
        }
        return { ok: true, origin, data: out };
      }
      case 'records': {
        const { query, offset, limit, scanLimit, previewChars } = operation;
        const db = await openExisting(operation.db);
        try {
          const store = db.transaction(operation.store, 'readonly').objectStore(operation.store);
          const total = await request(store.count());
          const records: DbRecord[] = [];
          let more = false;
          let partial = false;
          await new Promise<void>((resolve, reject) => {
            const req = store.openCursor();
            // Without a search, jump straight to the page.
            let position = query ? 0 : offset;
            let started = query !== '' || offset === 0;
            let matched = 0;
            let scanned = 0;
            req.onerror = () => reject(req.error ?? new Error('Records could not be read.'));
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return resolve();
              if (!started) {
                started = true;
                cursor.advance(offset);
                return;
              }
              if (records.length >= limit) {
                more = true;
                return resolve();
              }
              if (query && scanned >= scanLimit) {
                more = true;
                partial = true;
                return resolve();
              }
              scanned += 1;
              const key = toText(cursor.key).text;
              const value = toText(cursor.value);
              const hit =
                !query ||
                key.toLowerCase().includes(query) ||
                value.text.toLowerCase().includes(query);
              if (hit && (!query || matched++ >= offset)) {
                records.push({
                  position,
                  key,
                  preview: value.text.slice(0, previewChars).replace(/\s+/g, ' '),
                  length: value.length
                });
              }
              position += 1;
              cursor.continue();
            };
          });
          return { ok: true, origin, data: { total, records, more, partial } };
        } finally {
          db.close();
        }
      }
      case 'record': {
        const db = await openExisting(operation.db);
        try {
          const store = db.transaction(operation.store, 'readonly').objectStore(operation.store);
          const found = await new Promise<{ key: string; value: unknown } | null>(
            (resolve, reject) => {
              const req = store.openCursor();
              let moved = operation.position === 0;
              req.onerror = () => reject(req.error ?? new Error('The record could not be read.'));
              req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return resolve(null);
                if (!moved) {
                  moved = true;
                  cursor.advance(operation.position);
                  return;
                }
                resolve({ key: toText(cursor.key).text, value: cursor.value });
              };
            }
          );
          // The store changed since the list was read: don't show the wrong record.
          if (!found || found.key !== operation.key)
            return {
              ok: false,
              origin,
              error: 'This record moved or was removed. Go back and read the store again.'
            };
          const value = toText(found.value);
          return {
            ok: true,
            origin,
            data: {
              key: found.key,
              value: value.text,
              truncated: value.truncated,
              length: value.length
            } satisfies DbRecordValue
          };
        } finally {
          db.close();
        }
      }
      case 'caches': {
        if (typeof caches === 'undefined')
          return {
            ok: false,
            origin,
            error: 'Cache Storage needs a secure page (https or localhost).'
          };
        const names = await caches.keys();
        const out: CacheInfo[] = [];
        for (const name of names) {
          const cache = await caches.open(name);
          out.push({ name, count: (await cache.keys()).length });
        }
        return { ok: true, origin, data: out };
      }
      case 'cache-entries': {
        if (!(await caches.has(operation.cache)))
          return { ok: false, origin, error: `The cache “${operation.cache}” no longer exists.` };
        const cache = await caches.open(operation.cache);
        const keys = await cache.keys();
        const query = operation.query;
        const matching = query ? keys.filter((req) => req.url.toLowerCase().includes(query)) : keys;
        const entries: CacheEntry[] = matching
          .slice(operation.offset, operation.offset + operation.limit)
          .map((req) => ({ url: req.url, method: req.method }));
        return {
          ok: true,
          origin,
          data: { total: keys.length, matched: matching.length, entries } satisfies CacheEntryPage
        };
      }
      case 'cache-response': {
        if (!(await caches.has(operation.cache)))
          return { ok: false, origin, error: `The cache “${operation.cache}” no longer exists.` };
        const cache = await caches.open(operation.cache);
        const response = await cache.match(
          new Request(operation.url, { method: operation.method }),
          {
            ignoreMethod: operation.method !== 'GET' && operation.method !== 'HEAD'
          }
        );
        if (!response) return { ok: false, origin, error: 'That entry is no longer cached.' };
        const type = response.headers.get('content-type') ?? '';
        const textual = /^text\/|json|javascript|xml|svg|x-www-form-urlencoded/i.test(type);
        let body: string | null = null;
        let bodyNote = '';
        let bodyLength: number | null = null;
        if (response.type === 'opaque') bodyNote = 'Opaque response: the browser hides its body.';
        else if (!textual)
          bodyNote = type ? `Not shown (${type}).` : 'Not shown (no content type).';
        else {
          const text = await response.clone().text();
          bodyLength = text.length;
          body = text.length > maxText ? text.slice(0, maxText) : text;
          bodyNote =
            text.length > maxText
              ? `Showing the first ${maxText / 1024} KB of ${text.length.toLocaleString()} characters.`
              : '';
        }
        return {
          ok: true,
          origin,
          data: {
            status: response.status,
            statusText: response.statusText,
            type: response.type,
            headers: [...response.headers],
            body,
            bodyNote,
            bodyLength
          } satisfies CacheResponse
        };
      }
      default:
        return { ok: false, origin, error: 'Unsupported operation.' };
    }
  } catch (error) {
    return { ok: false, origin, error: message(error) };
  }
}

export interface SiteDataScriptingApi {
  executeScript(
    injection: chrome.scripting.ScriptInjection<[SiteDataOp, number], Promise<SiteDataResult>>
  ): Promise<Array<chrome.scripting.InjectionResult<Awaited<SiteDataResult>>>>;
}

export interface SiteDataService {
  databases(tabId: number): Promise<{ origin: string; databases: DbInfo[] }>;
  records(
    tabId: number,
    db: string,
    store: string,
    offset: number,
    query?: string
  ): Promise<RecordPage>;
  record(tabId: number, db: string, store: string, record: DbRecord): Promise<DbRecordValue>;
  caches(tabId: number): Promise<{ origin: string; caches: CacheInfo[] }>;
  cacheEntries(
    tabId: number,
    cache: string,
    offset: number,
    query?: string
  ): Promise<CacheEntryPage>;
  cacheResponse(tabId: number, cache: string, entry: CacheEntry): Promise<CacheResponse>;
}

export class SiteDataError extends Error {
  override name = 'SiteDataError';
}

export function createSiteDataService(
  scripting: SiteDataScriptingApi,
  explain: (error: unknown) => string
): SiteDataService {
  const run = async (tabId: number, operation: SiteDataOp) => {
    let results;
    try {
      results = await scripting.executeScript({
        target: { tabId, frameIds: [0] },
        func: siteDataOperation,
        args: [operation, MAX_TEXT]
      });
    } catch (error) {
      throw new SiteDataError(explain(error));
    }
    const result = results[0]?.result;
    if (!result) throw new SiteDataError('The page did not respond.');
    if (!result.ok) throw new SiteDataError(result.error);
    return result;
  };
  return {
    async databases(tabId) {
      const result = await run(tabId, { op: 'databases' });
      return { origin: result.origin, databases: result.data as DbInfo[] };
    },
    async records(tabId, db, store, offset, query = '') {
      const result = await run(tabId, {
        op: 'records',
        db,
        store,
        offset,
        limit: RECORD_PAGE,
        query: query.trim().toLowerCase(),
        scanLimit: SCAN_LIMIT,
        previewChars: PREVIEW_CHARS
      });
      return result.data as RecordPage;
    },
    async record(tabId, db, store, record) {
      const result = await run(tabId, {
        op: 'record',
        db,
        store,
        position: record.position,
        key: record.key
      });
      return result.data as DbRecordValue;
    },
    async caches(tabId) {
      const result = await run(tabId, { op: 'caches' });
      return { origin: result.origin, caches: result.data as CacheInfo[] };
    },
    async cacheEntries(tabId, cache, offset, query = '') {
      const result = await run(tabId, {
        op: 'cache-entries',
        cache,
        offset,
        limit: CACHE_PAGE,
        query: query.trim().toLowerCase()
      });
      return result.data as CacheEntryPage;
    },
    async cacheResponse(tabId, cache, entry) {
      const result = await run(tabId, {
        op: 'cache-response',
        cache,
        url: entry.url,
        method: entry.method
      });
      return result.data as CacheResponse;
    }
  };
}
