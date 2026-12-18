import type { Cookie, CookieRecord } from '../services/cookies';

/** Form state for the cookie editor, and its validation and conversion. */

export type SameSite = 'unspecified' | 'lax' | 'strict' | 'no_restriction';

export interface CookieDraft {
  name: string;
  value: string;
  domain: string;
  path: string;
  hostOnly: boolean;
  session: boolean;
  expires: string; // datetime-local
  sameSite: SameSite;
  secure: boolean;
  httpOnly: boolean;
  partitioned: boolean;
  topLevelSite: string;
}

export function toLocalInput(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function siteOf(url: string): string {
  try {
    const { protocol, hostname } = new URL(url);
    return `${protocol}//${hostname.split('.').slice(-2).join('.')}`;
  } catch {
    return '';
  }
}

export function draftFromCookie(
  cookie: Cookie | null,
  tab: { domain: string; url: string },
  nowMs: number
): CookieDraft {
  if (!cookie) {
    return {
      name: '',
      value: '',
      domain: tab.domain,
      path: '/',
      hostOnly: true,
      session: true,
      expires: toLocalInput(nowMs + 30 * 24 * 3600 * 1000),
      sameSite: 'lax',
      secure: tab.url.startsWith('https:'),
      httpOnly: false,
      partitioned: false,
      topLevelSite: siteOf(tab.url)
    };
  }
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain.replace(/^\./, ''),
    path: cookie.path,
    hostOnly: Boolean(cookie.hostOnly),
    session: Boolean(cookie.session || !cookie.expirationDate),
    expires: toLocalInput(
      cookie.expirationDate ? cookie.expirationDate * 1000 : nowMs + 30 * 24 * 3600 * 1000
    ),
    sameSite: (cookie.sameSite as SameSite) ?? 'unspecified',
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    partitioned: Boolean(cookie.partitionKey?.topLevelSite),
    topLevelSite: cookie.partitionKey?.topLevelSite ?? siteOf(tab.url)
  };
}

export function validateCookieDraft(
  draft: CookieDraft,
  nowMs: number
): Partial<Record<keyof CookieDraft, string>> {
  const errors: Partial<Record<keyof CookieDraft, string>> = {};
  if (!draft.name.trim()) errors.name = 'Enter a name.';
  else if (/[\s;=,]/.test(draft.name)) errors.name = 'Names can’t contain spaces, “;”, “=” or “,”.';
  if (/[;\r\n]/.test(draft.value))
    errors.value = 'Values can’t contain “;” or line breaks. Encode them first.';
  if (!draft.domain.trim()) errors.domain = 'Enter a domain.';
  else if (/[\s/:]/.test(draft.domain))
    errors.domain = 'Use a bare domain like example.com, without https:// or a path.';
  if (!draft.path.startsWith('/')) errors.path = 'The path must start with “/”.';
  if (!draft.session) {
    const ms = new Date(draft.expires).getTime();
    if (Number.isNaN(ms)) errors.expires = 'Choose a date and time.';
    else if (ms <= nowMs)
      errors.expires = 'This date is in the past, so the browser would delete the cookie.';
  }
  if (
    draft.name.startsWith('__Host-') &&
    (!draft.secure || draft.path !== '/' || !draft.hostOnly)
  ) {
    errors.name = '“__Host-” cookies need Secure, path “/” and host-only.';
  } else if (draft.name.startsWith('__Secure-') && !draft.secure) {
    errors.name = '“__Secure-” cookies need Secure.';
  }
  if (draft.sameSite === 'no_restriction' && !draft.secure)
    errors.sameSite = 'SameSite=None requires Secure.';
  if (draft.partitioned) {
    if (!draft.secure) errors.secure = 'Partitioned cookies must be Secure.';
    if (!/^https:\/\/[^/]+$/.test(draft.topLevelSite))
      errors.topLevelSite = 'Use a site like https://example.com.';
  }
  return errors;
}

export function recordFromDraft(draft: CookieDraft, original: Cookie | null): CookieRecord {
  return {
    name: draft.name.trim(),
    value: draft.value,
    domain: draft.hostOnly ? draft.domain.trim() : `.${draft.domain.trim().replace(/^\./, '')}`,
    hostOnly: draft.hostOnly,
    path: draft.path,
    secure: draft.secure,
    httpOnly: draft.httpOnly,
    sameSite: draft.sameSite,
    ...(draft.session
      ? {}
      : { expirationDate: Math.floor(new Date(draft.expires).getTime() / 1000) }),
    ...(original?.storeId ? { storeId: original.storeId } : {}),
    ...(draft.partitioned ? { partitionKey: { topLevelSite: draft.topLevelSite } } : {})
  };
}
