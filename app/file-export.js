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
  const stamp = now.toISOString().replace(/\.\d{3}Z$/, '').replace(/:/g, '-');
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

/**
 * Saves JSON to a file. Uses `chrome.downloads` (Save As dialog) when
 * available and falls back to an anchor download otherwise.
 *
 * @param {string} filename
 * @param {unknown} data
 * @returns {Promise<void>}
 */
export async function downloadJsonFile(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  // Revoke later: the download reads the blob asynchronously.
  const revoke = () => setTimeout(() => URL.revokeObjectURL(url), 60_000);

  try {
    if (typeof chrome !== 'undefined' && chrome.downloads && chrome.downloads.download) {
      await chrome.downloads.download({ url, filename, saveAs: true });
      return;
    }

    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    revoke();
  }
}
