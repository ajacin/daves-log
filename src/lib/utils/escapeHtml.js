const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/**
 * Escape a string before inserting it into `dangerouslySetInnerHTML`.
 *
 * The highlight overlays in the bulk-input components build HTML from user
 * text. Every raw segment must pass through this function; only the trusted
 * `<span>` wrapper may be added afterwards.
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char])
}
