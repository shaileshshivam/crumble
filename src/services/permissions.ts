/**
 * Host access. Crumble ships with `<all_urls>` as an optional permission:
 * it asks for a site (or all sites) only when the user wants to inspect it.
 * chrome.cookies only returns cookies for hosts the extension may access,
 * and chrome.scripting needs the same to read web storage.
 */

export interface PermissionsApi {
  contains(permissions: chrome.permissions.Permissions): Promise<boolean>;
  request(permissions: chrome.permissions.Permissions): Promise<boolean>;
  onAdded: { addListener(cb: () => void): void; removeListener(cb: () => void): void };
  onRemoved: { addListener(cb: () => void): void; removeListener(cb: () => void): void };
}

export interface SiteAccess {
  /** The current site's cookies and storage are readable. */
  site: boolean;
  /** Every site is readable (the "all cookies" view is complete). */
  all: boolean;
}

export interface PermissionService {
  check(url: string): Promise<SiteAccess>;
  /** Must be called from a user gesture (a click in the panel). */
  request(scope: 'site' | 'all', url: string): Promise<boolean>;
  onChanged(listener: () => void): () => void;
}

export const ALL_SITES = '<all_urls>';

// Second-level labels used under country TLDs (co.uk, com.au, …).
const SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'ne', 'or', 'go']);

/** example.com for app.example.com; example.co.uk for a.example.co.uk. */
export function registrableDomain(hostname: string): string {
  if (/^[\d.]+$/.test(hostname) || hostname.includes(':') || !hostname.includes('.'))
    return hostname;
  const labels = hostname.split('.');
  const take =
    labels.length >= 3 && labels.at(-1)!.length === 2 && SECOND_LEVEL.has(labels.at(-2)!) ? 3 : 2;
  return labels.slice(-take).join('.');
}

/** Match pattern for a page's whole site, so domain cookies are covered. */
export function sitePattern(url: string): string | null {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    const site = registrableDomain(hostname);
    return site === hostname && !hostname.includes('.') ? `*://${hostname}/*` : `*://*.${site}/*`;
  } catch {
    return null;
  }
}

export function createPermissionService(api: PermissionsApi): PermissionService {
  return {
    async check(url) {
      const all = await api.contains({ origins: [ALL_SITES] }).catch(() => false);
      if (all) return { site: true, all: true };
      const pattern = sitePattern(url);
      const site = pattern ? await api.contains({ origins: [pattern] }).catch(() => false) : false;
      return { site, all: false };
    },
    async request(scope, url) {
      const pattern = scope === 'all' ? ALL_SITES : sitePattern(url);
      if (!pattern) return false;
      return api.request({ origins: [pattern] }).catch(() => false);
    },
    onChanged(listener) {
      api.onAdded.addListener(listener);
      api.onRemoved.addListener(listener);
      return () => {
        api.onAdded.removeListener(listener);
        api.onRemoved.removeListener(listener);
      };
    }
  };
}

/** For tests and environments without a permissions API: everything granted. */
export const grantedPermissions: PermissionService = {
  check: async () => ({ site: true, all: true }),
  request: async () => true,
  onChanged: () => () => undefined
};
