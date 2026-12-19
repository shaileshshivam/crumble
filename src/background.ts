/**
 * Service worker. Its only job: open the side panel when the toolbar icon
 * (or the Alt+Shift+C shortcut, which triggers the action) is used. The
 * panel is window-wide and follows the active tab. No state lives here.
 */

export interface SidePanelBehaviorApi {
  setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
}

export async function enablePanelOnActionClick(
  sidePanel: SidePanelBehaviorApi | undefined,
  logger: Pick<typeof console, 'error'> = console
): Promise<boolean> {
  if (!sidePanel) {
    logger.error('Crumble: the Side Panel API is not available in this browser.');
    return false;
  }
  try {
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    return true;
  } catch (error) {
    logger.error('Crumble: could not set the side panel to open from the toolbar.', error);
    return false;
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
  // Runs on every service worker start, so the behaviour is always set.
  void enablePanelOnActionClick(chrome.sidePanel);
}
