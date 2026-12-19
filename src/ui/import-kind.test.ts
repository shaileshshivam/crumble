import { describe, expect, it } from 'vitest';
import { detectImportKind } from './import-kind';

describe('detectImportKind', () => {
  it('recognises each export format', () => {
    expect(detectImportKind([{ name: 'a', value: '1', domain: 'x.com' }])).toBe('cookies');
    expect(detectImportKind([])).toBe('cookies');
    expect(detectImportKind([{ key: 'k', value: 'v' }])).toBe('storage');
    expect(detectImportKind({ storageArea: 'localStorage', entries: [] })).toBe('storage');
    expect(detectImportKind({ kind: 'cookie-snatcher-profile-export', profile: {} })).toBe(
      'profile'
    );
    expect(detectImportKind({ name: 'p', cookies: [], localStorageEntries: [] })).toBe('profile');
  });

  it('rejects anything else', () => {
    expect(detectImportKind([1, 2])).toBe('unknown');
    expect(detectImportKind([{ foo: 1 }])).toBe('unknown');
    expect(detectImportKind('text')).toBe('unknown');
    expect(detectImportKind(null)).toBe('unknown');
  });
});
