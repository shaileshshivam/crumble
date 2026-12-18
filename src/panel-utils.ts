const TRANSIENT_STORAGE_ERROR_REGEX = /(Receiving end does not exist|Could not establish connection|No tab with id)/i;

export function isTransientStorageBridgeErrorMessage(message: string): boolean {
  return TRANSIENT_STORAGE_ERROR_REGEX.test(message);
}
