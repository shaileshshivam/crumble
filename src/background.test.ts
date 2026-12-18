import { describe, expect, it, vi } from 'vitest';
import { enablePanelOnActionClick } from './background';

describe('background', () => {
  it('opens the panel from the toolbar icon, window-wide', async () => {
    const setPanelBehavior = vi.fn().mockResolvedValue(undefined);
    await expect(enablePanelOnActionClick({ setPanelBehavior })).resolves.toBe(true);
    expect(setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true });
  });

  it('logs instead of throwing when the API is missing or fails', async () => {
    const logger = { error: vi.fn() };
    await expect(enablePanelOnActionClick(undefined, logger)).resolves.toBe(false);
    const failing = { setPanelBehavior: vi.fn().mockRejectedValue(new Error('nope')) };
    await expect(enablePanelOnActionClick(failing, logger)).resolves.toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(2);
  });
});
