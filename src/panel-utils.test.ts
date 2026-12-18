import { describe, expect, it } from 'vitest';
import { isTransientStorageBridgeErrorMessage } from './panel-utils';

describe('panel utilities', () => {
  it('detects transient storage bridge transport errors', () => {
    expect(
      isTransientStorageBridgeErrorMessage('Could not establish connection. Receiving end does not exist.')
    ).toBe(true);
    expect(isTransientStorageBridgeErrorMessage('No tab with id: 1234')).toBe(true);
    expect(isTransientStorageBridgeErrorMessage('Storage operation failed.')).toBe(false);
  });
});
