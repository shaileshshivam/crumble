// @ts-check

import { normalizePartitionKey, resolveHostOnly } from "./cookie-data.js";

/**
 * @typedef {{
 *   name: string;
 *   value: string;
 *   domain: string;
 *   path: string;
 *   secure: boolean;
 *   httpOnly: boolean;
 *   sameSite: string;
 *   storeId?: string | undefined;
 *   expirationDate?: number | undefined;
 *   hostOnly: boolean;
 *   partitionKey?: { topLevelSite?: string | undefined; hasCrossSiteAncestor?: boolean | undefined };
 * }} CookieImportDetails
 */

/**
 * @param {chrome.cookies.Cookie[]} cookies
 * @returns {{
 *   name: string;
 *   value: string;
 *   domain: string;
 *   path: string;
 *   secure: boolean;
 *   httpOnly: boolean;
 *   sameSite: string | null | undefined;
 *   expirationDate: number | undefined;
 *   storeId: string | undefined;
 *   hostOnly: boolean;
 *   partitionKey?: { topLevelSite?: string | undefined; hasCrossSiteAncestor?: boolean | undefined };
 * }[]}
 */
export function mapCookiesForExport(cookies) {
  return cookies.map((cookie) => {
    const partitionKey = normalizePartitionKey(cookie.partitionKey);
    return {
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: cookie.sameSite,
      expirationDate: cookie.expirationDate,
      storeId: cookie.storeId,
      hostOnly: resolveHostOnly(cookie),
      ...(partitionKey ? { partitionKey } : {}),
    };
  });
}

/**
 * @param {unknown} payload
 * @param {number} [nowMs]
 * @returns {{ total: number; invalidCount: number; validEntries: CookieImportDetails[] }}
 */
export function createCookieImportPlan(payload, nowMs = Date.now()) {
  if (!Array.isArray(payload)) {
    throw new Error("Input must be a JSON array.");
  }

  /** @type {CookieImportDetails[]} */
  const validEntries = [];
  let invalidCount = 0;

  payload.forEach((cookie) => {
    if (!cookie || typeof cookie !== "object") {
      invalidCount += 1;
      return;
    }

    const candidate = /** @type {{
     *  name?: unknown | undefined;
     *  value?: unknown | undefined;
     *  domain?: unknown | undefined;
     *  path?: unknown | undefined;
     *  secure?: unknown | undefined;
     *  httpOnly?: unknown | undefined;
     *  sameSite?: unknown | undefined;
     *  storeId?: unknown | undefined;
     *  expirationDate?: unknown | undefined;
     *  hostOnly?: unknown | undefined;
     *  partitionKey?: unknown | undefined;
     * }} */ (cookie);

    if (
      typeof candidate.name !== "string" ||
      typeof candidate.value !== "string" ||
      typeof candidate.domain !== "string"
    ) {
      invalidCount += 1;
      return;
    }

    const expirationDate =
      typeof candidate.expirationDate === "number" &&
      candidate.expirationDate * 1000 > nowMs
        ? candidate.expirationDate
        : undefined;
    const partitionKey = normalizePartitionKey(candidate.partitionKey);

    validEntries.push({
      name: candidate.name,
      value: candidate.value,
      domain: candidate.domain,
      path:
        typeof candidate.path === "string" && candidate.path
          ? candidate.path
          : "/",
      secure: Boolean(candidate.secure),
      httpOnly: Boolean(candidate.httpOnly),
      sameSite:
        typeof candidate.sameSite === "string" && candidate.sameSite
          ? candidate.sameSite
          : "lax",
      storeId:
        typeof candidate.storeId === "string" ? candidate.storeId : undefined,
      expirationDate,
      hostOnly: resolveHostOnly(candidate),
      ...(partitionKey ? { partitionKey } : {}),
    });
  });

  return {
    total: payload.length,
    invalidCount,
    validEntries,
  };
}
