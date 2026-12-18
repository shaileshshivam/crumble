/**
 * Read-only views of a page's IndexedDB and Cache Storage, read on demand
 * from the inspected tab's top frame (the extension's isolated world shares
 * both with the page's origin). Nothing is written, and opening a database
 * never creates or upgrades it.
 */

export const RECORD_PAGE = 50;
export const CACHE_PAGE = 100;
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
  /** Key, as display text. */
  key: string;
  /** Value as JSON text, with non-JSON types described. */
  value: string;
  truncated: boolean;
}

export interface CacheInfo {
  name: string;
  count: number;
}

export interface CacheEntry {
  url: string;
  method: string;
}

export interface CacheResponse {
  status: number;
  statusText: string;
  type: string;
  headers: Array<[string, string]>;
  /** Text body, when it's text and small enough. */
  body: string | null;
  bodyNote: string;
}

export type SiteDataOp =
  | { op: 'databases' }
  | { op: 'records'; db: string; store: string; offset: number; limit: number }
  | { op: 'caches' }
  | { op: 'cache-entries'; cache: string; offset: number; limit: number }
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
  const toText = (value: unknown): { text: string; truncated: boolean } => {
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
      ? { text: text.slice(0, maxText), truncated: true }
      : { text, truncated: false };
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
        const db = await openExisting(operation.db);
        try {
          const store = db.transaction(operation.store, 'readonly').objectStore(operation.store);
          const total = await request(store.count());
          const records: DbRecord[] = [];
          await new Promise<void>((resolve, reject) => {
            const req = store.openCursor();
            let skipped = operation.offset === 0;
            req.onerror = () => reject(req.error ?? new Error('Records could not be read.'));
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return resolve();
              if (!skipped) {
                skipped = true;
                cursor.advance(operation.offset);
                return;
              }
              const value = toText(cursor.value);
              records.push({
                key: toText(cursor.key).text,
                value: value.text,
                truncated: value.truncated
              });
              if (records.length >= operation.limit) return resolve();
              cursor.continue();
            };
          });
          return { ok: true, origin, data: { total, records } };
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
        const entries: CacheEntry[] = keys
          .slice(operation.offset, operation.offset + operation.limit)
          .map((req) => ({ url: req.url, method: req.method }));
        return { ok: true, origin, data: { total: keys.length, entries } };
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
        if (response.type === 'opaque') bodyNote = 'Opaque response: the browser hides its body.';
        else if (!textual)
          bodyNote = type ? `Not shown (${type}).` : 'Not shown (no content type).';
        else {
          const text = await response.clone().text();
          body = text.length > maxText ? text.slice(0, maxText) : text;
          bodyNote =
            text.length > maxText ? `First ${maxText / 1024} KB of ${text.length} characters.` : '';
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
            bodyNote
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
    offset: number
  ): Promise<{ total: number; records: DbRecord[] }>;
  caches(tabId: number): Promise<{ origin: string; caches: CacheInfo[] }>;
  cacheEntries(
    tabId: number,
    cache: string,
    offset: number
  ): Promise<{ total: number; entries: CacheEntry[] }>;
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
    async records(tabId, db, store, offset) {
      const result = await run(tabId, { op: 'records', db, store, offset, limit: RECORD_PAGE });
      return result.data as { total: number; records: DbRecord[] };
    },
    async caches(tabId) {
      const result = await run(tabId, { op: 'caches' });
      return { origin: result.origin, caches: result.data as CacheInfo[] };
    },
    async cacheEntries(tabId, cache, offset) {
      const result = await run(tabId, { op: 'cache-entries', cache, offset, limit: CACHE_PAGE });
      return result.data as { total: number; entries: CacheEntry[] };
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
