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
  /**
   * The key with its type (1 and "1" differ; binary keys by their bytes),
   * to be sure the record read later is this one.
   */
  keyId: string;
  /** The start of the value, on one line, for lists. */
  preview: string;
  /** Size of the whole value as text, in UTF-8 bytes. */
  size: number;
}

/** One record's whole value (up to MAX_TEXT characters). */
export interface DbRecordValue {
  key: string;
  /** Value as JSON text, with non-JSON types described. */
  value: string;
  truncated: boolean;
  /** Characters in the whole value text. */
  length: number;
}

export interface RecordPage {
  /** Records in the store. */
  total: number;
  records: DbRecord[];
  /** More records (or matches) after this page. */
  more: boolean;
  /** Where the next page starts reading (a position in the store). */
  next: number;
  /** A search stopped at its reading limit for this page; more may follow. */
  partial: boolean;
  /** Records a search read for this page. */
  scanned: number;
}

export interface CacheInfo {
  name: string;
  count: number;
}

export interface CacheEntry {
  url: string;
  method: string;
  /** Place among the cache's requests: one URL can be cached more than once. */
  index: number;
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
  /** Size of the whole body text in UTF-8 bytes, when it was read. */
  bodySize: number | null;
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
  | { op: 'record'; db: string; store: string; position: number; keyId: string }
  | { op: 'caches' }
  | { op: 'cache-entries'; cache: string; offset: number; limit: number; query: string }
  | { op: 'cache-response'; cache: string; url: string; method: string; index: number };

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
  /** UTF-8 size of text, counted without copying it. */
  const utf8Size = (text: string) => {
    let size = text.length;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        size += 2; // a surrogate pair: 4 bytes for 2 units
        i += 1;
      } else if (code >= 0x800) size += 2;
      else if (code >= 0x80) size += 1;
    }
    return size;
  };
  const hex = (bytes: Uint8Array, max: number) =>
    [...bytes.subarray(0, max)].map((b) => b.toString(16).padStart(2, '0')).join('') +
    (bytes.length > max ? '…' : '');
  const bytesOf = (input: ArrayBuffer | ArrayBufferView) =>
    input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);

  /** A key with its type, so 1 and "1", or two binary keys, never match. */
  const keyId = (key: unknown): string => {
    if (typeof key === 'number') return `n:${key}`;
    if (typeof key === 'string') return `s:${key}`;
    if (key instanceof Date) return `d:${key.getTime()}`;
    if (key instanceof ArrayBuffer || ArrayBuffer.isView(key))
      return `b:${hex(bytesOf(key), 4096)}`;
    if (Array.isArray(key)) return `a:[${key.map(keyId).join(',')}]`;
    return `?:${String(key)}`;
  };

  const toText = (
    value: unknown
  ): { text: string; whole: string; truncated: boolean; length: number } => {
    const seen = new WeakSet<object>();
    // Shared values are walked each time they appear: cap the total work.
    let budget = 200_000;
    const describe = (input: unknown, depth: number): unknown => {
      if (--budget < 0) return '[too large]';
      if (input === undefined) return '[undefined]';
      if (input === null || typeof input === 'boolean' || typeof input === 'string') return input;
      if (typeof input === 'number') return Number.isFinite(input) ? input : String(input);
      if (typeof input === 'bigint') return `${input}n`;
      if (typeof input !== 'object') return String(input);
      // Only a value that contains itself is circular; one used twice is not.
      if (seen.has(input)) return '[circular]';
      if (depth > 30) return '[too deep]';
      if (input instanceof Date)
        return Number.isNaN(input.getTime()) ? '[Invalid Date]' : input.toISOString();
      seen.add(input);
      try {
        return describeObject(input, depth);
      } finally {
        seen.delete(input);
      }
    };
    const describeObject = (input: object, depth: number): unknown => {
      if (input instanceof RegExp) return String(input);
      if (typeof Blob !== 'undefined' && input instanceof Blob)
        return `[${input instanceof File ? `File ${input.name}` : 'Blob'} ${input.type || 'no type'}, ${input.size} bytes]`;
      if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
        const bytes = bytesOf(input);
        const name = input instanceof ArrayBuffer ? 'ArrayBuffer' : input.constructor.name;
        return `[${name} ${bytes.length} bytes${bytes.length ? `: ${hex(bytes, 16)}` : ''}]`;
      }
      // Entries as pairs: keys of any type, none lost to another with the same text.
      if (input instanceof Map)
        return [...input].map(([k, v]) => ({
          key: describe(k, depth + 1),
          value: describe(v, depth + 1)
        }));
      if (input instanceof Set) return [...input].map((v) => describe(v, depth + 1));
      if (Array.isArray(input)) return input.map((v) => describe(v, depth + 1));
      const out: Record<string, unknown> = {};
      // defineProperty: a key named "__proto__" stays a key.
      for (const [k, v] of Object.entries(input))
        Object.defineProperty(out, k, {
          value: describe(v, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true
        });
      return out;
    };
    const described = describe(value, 0);
    const text = typeof described === 'string' ? described : JSON.stringify(described);
    return text.length > maxText
      ? { text: text.slice(0, maxText), whole: text, truncated: true, length: text.length }
      : { text, whole: text, truncated: false, length: text.length };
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
          const tx = db.transaction(operation.store, 'readonly');
          const store = tx.objectStore(operation.store);
          const total = await request(store.count());
          const records: DbRecord[] = [];
          let more = false;
          let partial = false;
          // offset is a position in the store: each page carries on from the last.
          let position = offset;
          let scanned = 0;
          await new Promise<void>((resolve, reject) => {
            tx.onabort = () => reject(tx.error ?? new Error('Reading the store was stopped.'));
            const req = store.openCursor();
            let started = offset === 0;
            req.onerror = () => reject(req.error ?? new Error('Records could not be read.'));
            req.onsuccess = () => {
              try {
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
                if (
                  !query ||
                  key.toLowerCase().includes(query) ||
                  value.text.toLowerCase().includes(query)
                ) {
                  records.push({
                    position,
                    key,
                    keyId: keyId(cursor.key),
                    preview: value.text.slice(0, previewChars).replace(/\s+/g, ' '),
                    size: utf8Size(value.whole)
                  });
                }
                position += 1;
                cursor.continue();
              } catch (error) {
                reject(error);
              }
            };
          });
          return {
            ok: true,
            origin,
            data: { total, records, more, next: position, partial, scanned } satisfies RecordPage
          };
        } finally {
          db.close();
        }
      }
      case 'record': {
        const db = await openExisting(operation.db);
        try {
          const tx = db.transaction(operation.store, 'readonly');
          const store = tx.objectStore(operation.store);
          const found = await new Promise<{ id: string; key: string; value: unknown } | null>(
            (resolve, reject) => {
              tx.onabort = () => reject(tx.error ?? new Error('Reading the record was stopped.'));
              const req = store.openCursor();
              let moved = operation.position === 0;
              req.onerror = () => reject(req.error ?? new Error('The record could not be read.'));
              req.onsuccess = () => {
                try {
                  const cursor = req.result;
                  if (!cursor) return resolve(null);
                  if (!moved) {
                    moved = true;
                    cursor.advance(operation.position);
                    return;
                  }
                  resolve({
                    id: keyId(cursor.key),
                    key: toText(cursor.key).text,
                    value: cursor.value
                  });
                } catch (error) {
                  reject(error);
                }
              };
            }
          );
          // The store changed since the list was read: don't show the wrong record.
          if (!found || found.id !== operation.keyId)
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
          .map((req) => ({ url: req.url, method: req.method, index: keys.indexOf(req) }));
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
        // The stored request itself, headers and all, so responses that
        // Vary on a header still match; the same URL can be cached twice.
        const keys = await cache.keys();
        const same = (req: Request | undefined) =>
          req !== undefined && req.url === operation.url && req.method === operation.method;
        const stored = same(keys[operation.index])
          ? keys[operation.index]
          : keys.find((req) => same(req));
        const ignoreMethod = operation.method !== 'GET' && operation.method !== 'HEAD';
        const response = stored
          ? ((await cache.match(stored, { ignoreMethod })) ??
            (await cache.match(stored, { ignoreMethod, ignoreVary: true })))
          : undefined;
        if (!response) return { ok: false, origin, error: 'That entry is no longer cached.' };
        const type = response.headers.get('content-type') ?? '';
        const textual = /^text\/|json|javascript|xml|svg|x-www-form-urlencoded/i.test(type);
        let body: string | null = null;
        let bodyNote = '';
        let bodySize: number | null = null;
        if (response.type === 'opaque') bodyNote = 'Opaque response: the browser hides its body.';
        else if (!textual)
          bodyNote = type ? `Not shown (${type}).` : 'Not shown (no content type).';
        else {
          const text = await response.clone().text();
          bodySize = utf8Size(text);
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
            bodySize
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

const TIMEOUT_MESSAGE =
  'The page didn’t answer. It may be paused in the debugger or showing a dialog. Try again.';

export function createSiteDataService(
  scripting: SiteDataScriptingApi,
  explain: (error: unknown) => string,
  timeoutMs = 20_000
): SiteDataService {
  const run = async (tabId: number, operation: SiteDataOp) => {
    let results;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      results = await Promise.race([
        scripting.executeScript({
          target: { tabId, frameIds: [0] },
          func: siteDataOperation,
          args: [operation, MAX_TEXT]
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new SiteDataError(TIMEOUT_MESSAGE)), timeoutMs);
        })
      ]);
    } catch (error) {
      throw error instanceof SiteDataError ? error : new SiteDataError(explain(error));
    } finally {
      clearTimeout(timer);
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
        keyId: record.keyId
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
        method: entry.method,
        index: entry.index
      });
      return result.data as CacheResponse;
    }
  };
}
