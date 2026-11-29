/**
 * Encoding rules for the mobile pairing QR code, shared by the web dialog and
 * the mobile "Sign in another device" screen. Pure and RN-safe.
 */

// Scheme, then a host with no whitespace or path delimiters, then anything
// without whitespace. React Native's URL class accepts almost any string, so
// this check is what rejects junk on mobile; the scanner applies a similar
// `https?://\S+` test when it reads the payload back.
const HTTP_URL_SHAPE = /^https?:\/\/[^\s/?#]+[^\s]*$/i;

/**
 * Normalize a user-entered server URL. Returns `null` when the value is not a
 * usable http(s) URL, which is how the pairing UI decides whether to render a QR.
 */
export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/$/, '');
  if (trimmed.length === 0) return null;
  if (!HTTP_URL_SHAPE.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return trimmed;
}

/**
 * Build the payload the phone scans. The mobile parser reads this with string
 * and regex operations, so keep the shape stable: scheme, `pair`, then `u` and
 * `c` as percent-encoded query parameters.
 */
export function buildPairLink(serverUrl: string, code: string): string {
  return `bookkeeprr://pair?u=${encodeURIComponent(serverUrl)}&c=${encodeURIComponent(code)}`;
}
