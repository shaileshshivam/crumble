import { describe, expect, it } from 'vitest';
import { createDeleteSnapshot } from './delete-snapshot.js';

function makeCookie(name, domain, expirationDate) {
  return /** @type {chrome.cookies.Cookie} */ ({
    name,
    value: `${name}-value`,
    domain,
    path: '/',
    secure: false,
    httpOnly: false,
    sameSite: 'lax',
    storeId: '0',
    session: !expirationDate,
    expirationDate
  });
}

describe('delete-snapshot', () => {
  it('creates a snapshot with metadata and cookies', () => {
    const snapshot = createDeleteSnapshot(
      [makeCookie('session', '.example.com', 2000000000)],
      'filtered',
      '2026-02-20T00:00:00.000Z'
    );

    expect(snapshot.kind).toBe('cookie-snatcher-delete-snapshot');
    expect(snapshot.version).toBe(1);
    expect(snapshot.reason).toBe('filtered');
    expect(snapshot.createdAt).toBe('2026-02-20T00:00:00.000Z');
    expect(snapshot.count).toBe(1);
    expect(snapshot.cookies).toHaveLength(1);
  });
});
