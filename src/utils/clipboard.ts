/**
 * Copy text to the clipboard with a safe fallback.
 *
 * `navigator.clipboard.writeText` rejects when the document is not focused or
 * the browser denies clipboard-write permission (for example inside an iframe
 * or after a denied permission prompt). Callers must never leave that promise
 * unhandled. This helper resolves to `true` when either the async Clipboard API
 * or the legacy `execCommand('copy')` path succeeded, and `false` otherwise.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or insecure context: fall through to the legacy path.
    }
  }
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
