import { classifyServerUrl } from '@bookkeeprr/logic';

/**
 * Resolve a cover/asset reference returned by the API into a URL the device can
 * load. Absolute `https` URLs (e.g. AniList covers) pass through unchanged, and
 * a public `http` URL (Google Books thumbnails often are) is upgraded to https;
 * root-relative paths (e.g. the server's `/api/img` cover proxy) are joined onto
 * the server origin. Returns null for empty input so callers can fall back to
 * the gradient placeholder.
 */
export function resolveAssetUri(serverUrl: string, uri: string | null | undefined): string | null {
  if (!uri) return null;
  if (/^http:\/\//i.test(uri)) return upgradePublicHttp(serverUrl, uri);
  if (/^https?:\/\//i.test(uri)) return uri;
  if (!serverUrl) return uri;
  const base = serverUrl.replace(/\/$/, '');
  return `${base}${uri.startsWith('/') ? '' : '/'}${uri}`;
}

/**
 * True when `uri` is on the bookkeeprr server's own origin, so it may carry
 * the bearer (the `/api/img` proxy, `/api/covers`, avatars). Requires the
 * server URL followed by `/` (or nothing): a plain prefix test would match a
 * look-alike host (`http://192.168.1.50` for `http://192.168.1.5`,
 * `https://bk.example.com.evil.net`, `https://bk.example.com@evil.net`).
 */
export function isServerAssetUri(serverUrl: string, uri: string): boolean {
  if (!serverUrl || !uri || /[\\\s]/.test(uri)) return false;
  const base = serverUrl.replace(/\/+$/, '');
  return uri === base || uri.startsWith(`${base}/`);
}

/** The bearer header for a server-origin asset; undefined for any other URL. */
export function serverAssetHeaders(
  serverUrl: string,
  token: string,
  uri: string,
): { Authorization: string } | undefined {
  return token && isServerAssetUri(serverUrl, uri)
    ? { Authorization: `Bearer ${token}` }
    : undefined;
}

/**
 * Plain http only on the home network (MP-12, MP3-6): a public `http://` image
 * URL from a metadata source is loaded over https instead. The server's own
 * URLs and home-network hosts are left as they are.
 */
function upgradePublicHttp(serverUrl: string, uri: string): string {
  if (isServerAssetUri(serverUrl, uri)) return uri;
  return classifyServerUrl(uri) === 'public-http' ? `https://${uri.slice('http://'.length)}` : uri;
}
