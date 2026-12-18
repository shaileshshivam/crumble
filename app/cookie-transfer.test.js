import { describe, expect, it } from 'vitest';
import { createCookieImportPlan, mapCookiesForExport } from './cookie-transfer.js';

describe('cookie-transfer', () => {
  it('maps cookies for export', () => {
    const payload = mapCookiesForExport([
      {
        name: 'session',
        value: 'abc',
        domain: '.example.com',
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        expirationDate: 1900000000,
        storeId: '0'
      }
    ]);

    expect(payload).toEqual([
      {
        name: 'session',
        value: 'abc',
        domain: '.example.com',
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        expirationDate: 1900000000,
        storeId: '0',
        hostOnly: false
      }
    ]);
  });

  it('exports host-only and partitioned cookies with their identity intact', () => {
    const [cookie] = mapCookiesForExport([
      {
        name: 'embed',
        value: 'v',
        domain: 'widget.example',
        hostOnly: true,
        path: '/',
        secure: true,
        httpOnly: false,
        sameSite: 'no_restriction',
        session: true,
        storeId: '0',
        partitionKey: {
          topLevelSite: 'https://site.test',
          hasCrossSiteAncestor: false
        }
      }
    ]);

    expect(cookie.hostOnly).toBe(true);
    expect(cookie.partitionKey).toEqual({
      topLevelSite: 'https://site.test',
      hasCrossSiteAncestor: false
    });
  });

  it('throws when import payload is not an array', () => {
    expect(() => createCookieImportPlan({ bad: true })).toThrow('Input must be a JSON array.');
  });

  it('normalizes valid cookies and counts invalid ones', () => {
    const now = 1700000000000;
    const plan = createCookieImportPlan(
      [
        {
          name: 'token',
          value: 'abc',
          domain: '.example.com',
          expirationDate: 1700000100,
          secure: 1,
          httpOnly: 0,
          sameSite: 'strict',
          path: '/auth'
        },
        {
          name: 'old',
          value: '1',
          domain: '.example.com',
          expirationDate: 1600000000
        },
        {
          name: 'broken',
          value: 1,
          domain: '.example.com'
        }
      ],
      now
    );

    expect(plan.total).toBe(3);
    expect(plan.invalidCount).toBe(1);
    expect(plan.validEntries).toEqual([
      {
        name: 'token',
        value: 'abc',
        domain: '.example.com',
        path: '/auth',
        secure: true,
        httpOnly: false,
        sameSite: 'strict',
        storeId: undefined,
        expirationDate: 1700000100,
        hostOnly: false
      },
      {
        name: 'old',
        value: '1',
        domain: '.example.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax',
        storeId: undefined,
        expirationDate: undefined,
        hostOnly: false
      }
    ]);
  });

  it('infers host-only from a missing leading dot for files from older versions', () => {
    const plan = createCookieImportPlan([
      { name: 'a', value: '1', domain: 'app.example.com' },
      { name: 'b', value: '1', domain: '.example.com' },
      { name: 'c', value: '1', domain: 'app.example.com', hostOnly: false }
    ]);

    expect(plan.validEntries.map((entry) => entry.hostOnly)).toEqual([true, false, false]);
  });

  it('keeps a valid partition key and drops a malformed one on import', () => {
    const plan = createCookieImportPlan([
      {
        name: 'a',
        value: '1',
        domain: 'w.test',
        partitionKey: { topLevelSite: 'https://s.test' }
      },
      {
        name: 'b',
        value: '1',
        domain: 'w.test',
        partitionKey: { topLevelSite: 42 }
      }
    ]);

    expect(plan.validEntries[0].partitionKey).toEqual({
      topLevelSite: 'https://s.test'
    });
    expect('partitionKey' in plan.validEntries[1]).toBe(false);
  });
});
