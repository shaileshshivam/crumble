// @ts-check

import { getCookieIdentityKey } from './cookie-data.js';

/**
 * @returns {Promise<chrome.tabs.Tab | null>}
 */
export function queryActiveTab() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const runtimeError = chrome.runtime.lastError;
      if (runtimeError) {
        reject(new Error(runtimeError.message));
        return;
      }

      resolve(tabs && tabs.length > 0 ? tabs[0] ?? null : null);
    });
  });
}

/**
 * @param {chrome.cookies.GetAllDetails} details
 * @returns {Promise<chrome.cookies.Cookie[]>}
 */
function getAllCookiesWith(details) {
  return new Promise((resolve, reject) => {
    try {
      chrome.cookies.getAll(details, (cookies) => {
        const runtimeError = chrome.runtime.lastError;
        if (runtimeError) {
          reject(new Error(runtimeError.message));
          return;
        }

        resolve(cookies || []);
      });
    } catch (error) {
      // Older Chrome versions reject unknown keys such as `partitionKey`
      // synchronously during argument validation.
      reject(error);
    }
  });
}

/**
 * Returns every cookie, including partitioned (CHIPS) cookies.
 *
 * `getAll({})` omits partitioned cookies; `getAll({ partitionKey: {} })`
 * (Chrome 119+) returns cookies from all partitions. Both are queried and
 * merged so that behaviour is correct whichever set the browser returns for
 * each call, and older browsers still get unpartitioned cookies.
 *
 * @returns {Promise<chrome.cookies.Cookie[]>}
 */
export async function getAllCookies() {
  const [unpartitioned, partitioned] = await Promise.all([
    getAllCookiesWith({}),
    getAllCookiesWith(/** @type {chrome.cookies.GetAllDetails} */ ({ partitionKey: {} })).catch(
      () => /** @type {chrome.cookies.Cookie[]} */ ([])
    )
  ]);

  return mergeCookieLists(unpartitioned, partitioned);
}

/**
 * @param {chrome.cookies.Cookie[]} primary
 * @param {chrome.cookies.Cookie[]} secondary
 * @returns {chrome.cookies.Cookie[]}
 */
export function mergeCookieLists(primary, secondary) {
  const seen = new Set();
  /** @type {chrome.cookies.Cookie[]} */
  const merged = [];
  for (const cookie of [...primary, ...secondary]) {
    const key = getCookieIdentityKey(cookie);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(cookie);
  }
  return merged;
}
