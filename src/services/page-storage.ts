/**
 * Reads and writes a page's localStorage / sessionStorage by injecting a
 * small function on demand with chrome.scripting.executeScript. Nothing runs
 * in pages the user never inspects, and every frame (iframes included) can
 * be reached.
 *
 * The injected function runs in the extension's isolated world, which shares
 * Web Storage with the page's origin but not the page's JavaScript.
 */

export type StorageArea = 'localStorage' | 'sessionStorage';

export interface StorageEntry {
  key: string;
  value: string;
}

export interface FrameStorage {
  frameId: number;
  origin: string;
  entries: StorageEntry[];
  /** Set when the frame refused access (sandboxed, opaque origin, disabled storage). */
  error: string | null;
}

type Operation =
  | { op: 'read'; area: StorageArea }
  | { op: 'set'; area: StorageArea; key: string; value: string }
  | { op: 'remove'; area: StorageArea; key: string }
  | { op: 'clear'; area: StorageArea };

interface PageResult {
  ok: boolean;
  origin: string;
  entries?: StorageEntry[];
  error?: string;
}

export interface ScriptingApi {
  executeScript(
    injection: chrome.scripting.ScriptInjection<[Operation], PageResult>
  ): Promise<Array<chrome.scripting.InjectionResult<PageResult>>>;
}

export interface PageStorageService {
  /** Reads an area in the top frame, or in every frame when `allFrames`. */
  read(
    tabId: number,
    area: StorageArea,
    options?: { allFrames?: boolean }
  ): Promise<FrameStorage[]>;
  set(
    tabId: number,
    area: StorageArea,
    key: string,
    value: string,
    frameId?: number
  ): Promise<void>;
  remove(tabId: number, area: StorageArea, key: string, frameId?: number): Promise<void>;
  clear(tabId: number, area: StorageArea, frameId?: number): Promise<void>;
}

export class PageStorageError extends Error {
  override name = 'PageStorageError';
}

/**
 * Runs inside the page. Must be self-contained: it is serialized and
 * injected, so it cannot reference anything outside its own body.
 */
export function pageStorageOperation(operation: Operation): PageResult {
  const origin = location.origin;
  try {
    const storage =
      operation.area === 'sessionStorage' ? window.sessionStorage : window.localStorage;
    switch (operation.op) {
      case 'read': {
        const entries: StorageEntry[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (key !== null) entries.push({ key, value: storage.getItem(key) ?? '' });
        }
        return { ok: true, origin, entries };
      }
      case 'set':
        storage.setItem(operation.key, operation.value);
        return { ok: true, origin };
      case 'remove':
        storage.removeItem(operation.key);
        return { ok: true, origin };
      case 'clear':
        storage.clear();
        return { ok: true, origin };
      default:
        return { ok: false, origin, error: 'Unsupported storage operation.' };
    }
  } catch (error) {
    // DOMException (quota, security) isn't always an Error instance across realms.
    const message =
      error && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : String(error);
    return { ok: false, origin, error: message };
  }
}

export function createPageStorageService(scripting: ScriptingApi): PageStorageService {
  const run = async (
    tabId: number,
    operation: Operation,
    target: { allFrames?: boolean; frameId?: number } = {}
  ) => {
    const injectionTarget: chrome.scripting.InjectionTarget =
      target.frameId !== undefined
        ? { tabId, frameIds: [target.frameId] }
        : target.allFrames
          ? { tabId, allFrames: true }
          : { tabId };
    try {
      return await scripting.executeScript({
        target: injectionTarget,
        func: pageStorageOperation,
        args: [operation]
      });
    } catch (error) {
      throw new PageStorageError(explainInjectionError(error));
    }
  };

  const mutate = async (tabId: number, operation: Operation, frameId?: number) => {
    const results = await run(tabId, operation, frameId === undefined ? {} : { frameId });
    const result = results[0]?.result;
    if (!result) throw new PageStorageError('The page did not respond.');
    if (!result.ok) throw new PageStorageError(result.error ?? 'Storage operation failed.');
  };

  return {
    async read(tabId, area, options = {}) {
      const results = await run(
        tabId,
        { op: 'read', area },
        options.allFrames ? { allFrames: true } : {}
      );
      return results
        .filter((item) => item.result)
        .map((item) => {
          const result = item.result as PageResult;
          return {
            frameId: item.frameId,
            origin: result.origin,
            entries: result.ok ? (result.entries ?? []) : [],
            error: result.ok ? null : (result.error ?? 'Storage is not available in this frame.')
          };
        });
    },
    set: (tabId, area, key, value, frameId) =>
      mutate(tabId, { op: 'set', area, key, value }, frameId),
    remove: (tabId, area, key, frameId) => mutate(tabId, { op: 'remove', area, key }, frameId),
    clear: (tabId, area, frameId) => mutate(tabId, { op: 'clear', area }, frameId)
  };
}

/** Turns Chrome's injection errors into something a person can act on. */
export function explainInjectionError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/Cannot access contents of (url|the page)|Missing host permission/i.test(message)) {
    return 'Crumble needs permission to read this site. Grant access to inspect its storage.';
  }
  if (/cannot be scripted|chrome:\/\/|extensions gallery|Cannot access a chrome/i.test(message)) {
    return 'Browser pages can’t be inspected.';
  }
  if (/No tab with id|Frame with ID .* was removed|No frame with id/i.test(message)) {
    return 'The page changed while reading. Try again.';
  }
  return message || 'Storage could not be read.';
}
