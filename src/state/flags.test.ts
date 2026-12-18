import { describe, expect, it } from 'vitest';
import { parseFlag } from './flags';

describe('parseFlag', () => {
  it.each([
    ['true', true, 'false'],
    ['false', false, 'true'],
    ['TRUE', true, 'FALSE'],
    ['Yes', true, 'No'],
    ['1', true, '0'],
    ['0', false, '1'],
    ['off', false, 'on'],
    ['Disabled', false, 'Enabled']
  ])('%s flips to its opposite', (value, on, opposite) => {
    expect(parseFlag(value)).toEqual({ on, opposite });
  });

  it.each(['', '2', 'truthy', 'dark', ' true'])('%j is not a flag', (value) => {
    expect(parseFlag(value)).toBeNull();
  });
});
