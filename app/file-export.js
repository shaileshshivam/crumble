// @ts-check

/**
 * Builds a filesystem-safe export filename such as
 * `crumble-cookies-example.com-2026-12-18T10-30-00.json`.
 *
 * @param {string} kind e.g. "cookies", "localStorage", "profile"
 * @param {string} [label] e.g. a domain or profile name
 * @param {Date} [now]
 * @returns {string}
 */
export function buildExportFilename(kind, label = '', now = new Date()) {
  const stamp = now
    .toISOString()
    .replace(/\.\d{3}Z$/, '')
    .replace(/:/g, '-');
  const parts = ['crumble', kind, label, stamp]
    .map((part) => sanitizeFilenamePart(part))
    .filter(Boolean);
  return `${parts.join('-')}.json`;
}

/**
 * @param {string} value
 * @returns {string}
 */
function sanitizeFilenamePart(value) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 60);
}
