import { describe, expect, it } from 'vitest';
import { createProfileRecord, isProfileRecord } from './profile-store.js';

describe('profile-store', () => {
  it('creates a normalized profile record', () => {
    const profile = createProfileRecord({
      name: '  Staging  ',
      cookies: [
        /** @type {chrome.cookies.Cookie} */ ({
          name: 'token',
          value: 'abc',
          domain: '.example.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
          storeId: '0',
          session: true
        })
      ],
      localStorageEntries: [
        { key: 'theme', value: 'light' },
        { key: 'theme', value: 'dark' }
      ],
      sessionStorageEntries: [{ key: 'sid', value: '123' }]
    });

    expect(profile.name).toBe('Staging');
    expect(profile.cookies).toHaveLength(1);
    expect(profile.localStorageEntries).toEqual([{ key: 'theme', value: 'dark' }]);
    expect(isProfileRecord(profile)).toBe(true);
  });

  it('throws when profile name is empty', () => {
    expect(() =>
      createProfileRecord({
        name: '   ',
        cookies: [],
        localStorageEntries: [],
        sessionStorageEntries: []
      })
    ).toThrow('Profile name is required.');
  });
});
