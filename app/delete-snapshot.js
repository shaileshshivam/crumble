// @ts-check

import { mapCookiesForExport } from './cookie-transfer.js';

export const DELETE_SNAPSHOT_STORAGE_KEY = 'cookieSnatcher.lastDeleteSnapshot';
export const DELETE_SNAPSHOT_KIND = 'cookie-snatcher-delete-snapshot';
export const DELETE_SNAPSHOT_VERSION = 1;

/**
 * @param {chrome.cookies.Cookie[]} cookies
 * @param {string} reason
 * @param {string} [createdAt]
 */
export function createDeleteSnapshot(cookies, reason, createdAt = new Date().toISOString()) {
  return {
    kind: DELETE_SNAPSHOT_KIND,
    version: DELETE_SNAPSHOT_VERSION,
    reason,
    createdAt,
    count: cookies.length,
    cookies: mapCookiesForExport(cookies)
  };
}

/**
 * @param {unknown} value
 * @returns {value is {
 *   kind: string;
 *   version: number;
 *   reason: string;
 *   createdAt: string;
 *   count: number;
 *   cookies: Array<{
 *     name: string;
 *     value: string;
 *     domain: string;
 *     path?: string | undefined;
 *     secure?: boolean | undefined;
 *     httpOnly?: boolean | undefined;
 *     sameSite?: string | null | undefined;
 *     expirationDate?: number | undefined;
 *     storeId?: string | undefined;
 *     hostOnly?: boolean | undefined;
 *     partitionKey?: { topLevelSite?: string | undefined; hasCrossSiteAncestor?: boolean | undefined };
 *   }>;
 * }}
 */
export function isDeleteSnapshot(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = /** @type {{
   * kind?: unknown | undefined;
   * version?: unknown | undefined;
   * reason?: unknown | undefined;
   * createdAt?: unknown | undefined;
   * count?: unknown | undefined;
   * cookies?: unknown | undefined;
   * }} */ (value);

  return (
    candidate.kind === DELETE_SNAPSHOT_KIND &&
    candidate.version === DELETE_SNAPSHOT_VERSION &&
    typeof candidate.reason === 'string' &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.count === 'number' &&
    Array.isArray(candidate.cookies)
  );
}
