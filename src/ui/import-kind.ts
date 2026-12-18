export type ImportKind = 'cookies' | 'storage' | 'profile' | 'unknown';

/** Works out what a pasted/loaded JSON document is. */
export function detectImportKind(data: unknown): ImportKind {
  if (Array.isArray(data)) {
    const first = data.find((item) => item && typeof item === 'object') as
      | Record<string, unknown>
      | undefined;
    if (!first) return data.length === 0 ? 'cookies' : 'unknown';
    if ('domain' in first && 'name' in first) return 'cookies';
    if ('key' in first && 'value' in first) return 'storage';
    return 'unknown';
  }
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (typeof record.kind === 'string' && record.kind.includes('profile')) return 'profile';
    if ('cookies' in record && ('localStorageEntries' in record || 'name' in record))
      return 'profile';
    if ('storageArea' in record || 'entries' in record) return 'storage';
  }
  return 'unknown';
}
