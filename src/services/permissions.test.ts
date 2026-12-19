import { describe, expect, it, vi } from 'vitest';
import { createFakePermissions } from '../test/fakes';
import { createPermissionService, registrableDomain, sitePattern } from './permissions';

describe('permissions', () => {
  it('derives the site pattern so domain cookies are covered', () => {
    expect(registrableDomain('app.example.com')).toBe('example.com');
    expect(registrableDomain('shop.example.co.uk')).toBe('example.co.uk');
    expect(registrableDomain('localhost')).toBe('localhost');
    // Public Suffix List, private part included: each tenant is its own site.
    expect(registrableDomain('alice.github.io')).toBe('alice.github.io');
    expect(registrableDomain('x.alice.github.io')).toBe('alice.github.io');
    expect(registrableDomain('a.b.example.com.au')).toBe('example.com.au');
    expect(registrableDomain('city.kawasaki.jp')).toBe('city.kawasaki.jp');
    expect(registrableDomain('.example.com')).toBe('example.com');
    expect(sitePattern('https://alice.github.io/blog')).toBe('*://*.alice.github.io/*');
    expect(registrableDomain('127.0.0.1')).toBe('127.0.0.1');
    expect(sitePattern('https://app.example.com/x?y')).toBe('*://*.example.com/*');
    expect(sitePattern('http://localhost:3000/')).toBe('*://localhost/*');
    expect(sitePattern('chrome://settings')).toBeNull();
  });

  it('checks and requests access', async () => {
    const fake = createFakePermissions();
    const service = createPermissionService(fake.api);
    expect(await service.check('https://app.example.com/')).toEqual({ site: false, all: false });

    const listener = vi.fn();
    service.onChanged(listener);
    expect(await service.request('site', 'https://app.example.com/')).toBe(true);
    expect(fake.requests).toEqual([['*://*.example.com/*']]);
    expect(listener).toHaveBeenCalled();
    expect(await service.check('https://other.example.com/')).toEqual({ site: true, all: false });

    await service.request('all', 'https://app.example.com/');
    expect(await service.check('https://anything.org/')).toEqual({ site: true, all: true });
  });

  it('reports a declined request', async () => {
    const service = createPermissionService(createFakePermissions([], { userAccepts: false }).api);
    expect(await service.request('site', 'https://x.com/')).toBe(false);
  });
});
