// @ts-check

import { mapCookiesForExport } from './cookie-transfer.js';

export const PROFILE_STORAGE_KEY = 'cookieSnatcher.profiles.v1';
export const PROFILE_KIND = 'cookie-snatcher-profile';
export const PROFILE_VERSION = 1;

/**
 * @param {{
 *   id?: string | undefined;
 *   name: string;
 *   cookies: chrome.cookies.Cookie[];
 *   localStorageEntries: { key: string; value: string }[];
 *   sessionStorageEntries: { key: string; value: string }[];
 *   createdAt?: string | undefined;
 *   updatedAt?: string | undefined;
 * }} input
 */
export function createProfileRecord(input) {
  const now = new Date().toISOString();
  const id = input.id && input.id.trim() ? input.id : createProfileId();
  const name = input.name.trim();
  if (!name) {
    throw new Error('Profile name is required.');
  }

  return {
    kind: PROFILE_KIND,
    version: PROFILE_VERSION,
    id,
    name,
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
    cookies: mapCookiesForExport(input.cookies || []),
    localStorageEntries: normalizeStorageEntries(input.localStorageEntries || []),
    sessionStorageEntries: normalizeStorageEntries(input.sessionStorageEntries || [])
  };
}

/**
 * @param {unknown} value
 * @returns {value is ReturnType<typeof createProfileRecord>}
 */
export function isProfileRecord(value) {
  if (!value || typeof value !== 'object') return false;

  const candidate = /** @type {{
   *   kind?: unknown | undefined;
   *   version?: unknown | undefined;
   *   id?: unknown | undefined;
   *   name?: unknown | undefined;
   *   createdAt?: unknown | undefined;
   *   updatedAt?: unknown | undefined;
   *   cookies?: unknown | undefined;
   *   localStorageEntries?: unknown | undefined;
   *   sessionStorageEntries?: unknown | undefined;
   * }} */ (value);

  return (
    candidate.kind === PROFILE_KIND &&
    candidate.version === PROFILE_VERSION &&
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.updatedAt === 'string' &&
    Array.isArray(candidate.cookies) &&
    Array.isArray(candidate.localStorageEntries) &&
    Array.isArray(candidate.sessionStorageEntries)
  );
}

/**
 * @param {{ key: string; value: string }[]} entries
 */
function normalizeStorageEntries(entries) {
  /** @type {Map<string, string>} */
  const deduped = new Map();

  entries.forEach((entry) => {
    if (!entry || typeof entry.key !== 'string' || !entry.key.trim()) {
      return;
    }

    deduped.set(
      entry.key,
      typeof entry.value === 'string' ? entry.value : String(entry.value ?? '')
    );
  });

  return [...deduped.entries()].map(([key, value]) => ({ key, value }));
}

function createProfileId() {
  return `profile_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
