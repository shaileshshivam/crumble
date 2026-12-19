/**
 * Copies text to the clipboard. Uses the async Clipboard API and falls back
 * to a hidden textarea + execCommand, which still works when the side panel
 * document is not focused (the async API rejects in that case).
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }

  // Selecting the textarea steals focus; give it back so keyboard users
  // stay on the control they used.
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  } finally {
    previousFocus?.focus({ preventScroll: true });
  }
}
