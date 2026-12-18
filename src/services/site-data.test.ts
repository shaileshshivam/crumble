import { describe, expect, it, vi } from 'vitest';
import { createSiteDataService, MAX_TEXT, RECORD_PAGE, SiteDataError } from './site-data';

function setup(result: unknown, fail?: Error) {
  const executeScript = vi.fn(async () => {
    if (fail) throw fail;
    return [{ frameId: 0, documentId: '', result }] as never;
  });
  const service = createSiteDataService({ executeScript }, (e) => `explained: ${String(e)}`);
  return { service, executeScript };
}

describe('site data service', () => {
  it('reads from the top frame with a page size and text cap', async () => {
    const { service, executeScript } = setup({
      ok: true,
      origin: 'https://a.test',
      data: { total: 1, records: [{ key: '1', value: '{}', truncated: false }] }
    });
    expect(await service.records(4, 'shop', 'orders', 50)).toEqual({
      total: 1,
      records: [{ key: '1', value: '{}', truncated: false }]
    });
    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 4, frameIds: [0] },
        args: [
          { op: 'records', db: 'shop', store: 'orders', offset: 50, limit: RECORD_PAGE },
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
