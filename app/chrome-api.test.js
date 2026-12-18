import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAllCookies, mergeCookieLists } from './chrome-api.js';

const plain = { name: 'a', domain: '.x.test', path: '/', storeId: '0' };
const chips = { ...plain, name: 'p', partitionKey: { topLevelSite: 'https://s.test' } };

describe('chrome-api cookies', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('merges unpartitioned and partitioned results without duplicates', () => {
    expect(mergeCookieLists([plain], [plain, chips])).toEqual([plain, chips]);
  });

  it('returns partitioned cookies alongside unpartitioned ones', async () => {
    vi.stubGlobal('chrome', {
      runtime: { lastError: undefined },
      cookies: {
        getAll: (details, callback) => callback(details.partitionKey ? [plain, chips] : [plain])
      }
    });
    await expect(getAllCookies()).resolves.toEqual([plain, chips]);
  });

  it('falls back to unpartitioned cookies when partitionKey is unsupported', async () => {
    vi.stubGlobal('chrome', {
      runtime: { lastError: undefined },
      cookies: {
        getAll: (details, callback) => {
          if (details.partitionKey) throw new Error('Unexpected property: partitionKey');
          callback([plain]);
        }
      }
    });
    await expect(getAllCookies()).resolves.toEqual([plain]);
  });
});
