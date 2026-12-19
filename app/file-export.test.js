import { describe, expect, it } from 'vitest';
import { buildExportFilename } from './file-export.js';

describe('file-export', () => {
  const now = new Date('2026-12-18T10:30:00.123Z');

  it('builds a timestamped, filesystem-safe filename', () => {
    expect(buildExportFilename('cookies', 'example.com', now)).toBe(
      'crumble-cookies-example.com-2026-12-18T10-30-00.json'
    );
  });

  it('sanitizes unsafe characters and omits empty labels', () => {
    expect(buildExportFilename('profile', 'QA / staging: admin', now)).toBe(
      'crumble-profile-QA_staging_admin-2026-12-18T10-30-00.json'
    );
    expect(buildExportFilename('cookies', '', now)).toBe(
      'crumble-cookies-2026-12-18T10-30-00.json'
    );
  });
});
