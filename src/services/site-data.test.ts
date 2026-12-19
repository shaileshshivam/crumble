import { describe, expect, it, vi } from 'vitest';
import {
  CACHE_PAGE,
  createSiteDataService,
  MAX_TEXT,
  PREVIEW_CHARS,
  RECORD_PAGE,
  SCAN_LIMIT,
  SiteDataError
} from './site-data';

function setup(result: unknown, fail?: Error) {
  const executeScript = vi.fn(async () => {
    if (fail) throw fail;
    return [{ frameId: 0, documentId: '', result }] as never;
  });
  const service = createSiteDataService({ executeScript }, (e) => `explained: ${String(e)}`);
  return { service, executeScript };
}

describe('site data service', () => {
  it('reads from the top frame with a page size, a search and a text cap', async () => {
    const page = {
      total: 1,
      records: [{ position: 50, key: '1', preview: '{}', length: 2 }],
      more: false,
      partial: false
    };
    const { service, executeScript } = setup({
      ok: true,
      origin: 'https://a.test',
      data: page
    });
    expect(await service.records(4, 'shop', 'orders', 50, '  Ada ')).toEqual(page);
    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 4, frameIds: [0] },
        args: [
          {
            op: 'records',
            db: 'shop',
            store: 'orders',
            offset: 50,
            limit: RECORD_PAGE,
            query: 'ada',
            scanLimit: SCAN_LIMIT,
            previewChars: PREVIEW_CHARS
          },
          MAX_TEXT
        ]
      })
    );
  });

  it('reads one whole record by its place, and cache entries with a search', async () => {
    const { service, executeScript } = setup({ ok: true, origin: 'https://a.test', data: {} });
    await service.record(2, 'shop', 'orders', { position: 7, key: 'k', preview: '', length: 1 });
    expect(executeScript).toHaveBeenLastCalledWith(
      expect.objectContaining({
        args: [{ op: 'record', db: 'shop', store: 'orders', position: 7, key: 'k' }, MAX_TEXT]
      })
    );
    await service.cacheEntries(2, 'v1', 100, 'API');
    expect(executeScript).toHaveBeenLastCalledWith(
      expect.objectContaining({
        args: [
          { op: 'cache-entries', cache: 'v1', offset: 100, limit: CACHE_PAGE, query: 'api' },
          MAX_TEXT
        ]
      })
    );
  });

  it('passes page errors and injection errors through as messages', async () => {
    await expect(
      setup({
        ok: false,
        origin: 'http://a.test',
        error: 'Cache Storage needs a secure page.'
      }).service.caches(1)
    ).rejects.toThrow('Cache Storage needs a secure page.');
    const failing = setup(null, new Error('Cannot access contents of the page'));
    await expect(failing.service.databases(1)).rejects.toBeInstanceOf(SiteDataError);
    await expect(failing.service.databases(1)).rejects.toThrow(/^explained:/);
    await expect(setup(undefined).service.caches(1)).rejects.toThrow('The page did not respond.');
  });
});
