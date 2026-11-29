const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const FORBIDDEN_SCHEMES = new Set([
  'http',
  'https',
  'javascript',
  'vbscript',
  'data',
  'blob',
  'file',
  'about',
]);

/** Redirect URIs a dynamically registered public client may use. */
export function validateRegistrationRedirectUri(uri: string): boolean {
  if (uri.length === 0 || uri.includes('#')) return false;
  const m = /^([a-z][a-z0-9+.-]*):/.exec(uri);
  if (m === null) return false;
  const scheme = m[1]!;
  if (scheme === 'https' || scheme === 'http') {
    let u: URL;
    try {
      u = new URL(uri);
    } catch {
      return false;
    }
    if (u.hash !== '') return false;
    if (scheme === 'https') return u.hostname !== '';
    return LOOPBACK_HOSTS.has(u.hostname);
  }
  return !FORBIDDEN_SCHEMES.has(scheme);
}
