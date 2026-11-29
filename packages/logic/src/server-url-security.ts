// Which bookkeeprr server URLs the mobile app may use over plain http.
//
// Rule (decided 2026-11-24): http is allowed only for home-network hosts,
// judged by the LITERAL host in the URL, never by resolving it (a public DNS
// name that resolves to a private address would otherwise downgrade the
// check). Everything else must use https. Pure string parsing, no `URL`
// (React Native's URL lacks `hostname`), so it runs in the app and on web.

/** Shown when an http URL points outside the home network. */
export const PUBLIC_HTTP_MESSAGE = 'Use https for servers outside your home network';

/** Shown next to an allowed http server. */
export const UNENCRYPTED_NOTE_TITLE = 'Unencrypted connection';

export type ServerUrlSecurity = 'https' | 'home-http' | 'public-http' | 'invalid';

const HOME_SUFFIXES = ['.local', '.lan', '.home.arpa', '.internal', '.ts.net'];

/** Shown when a URL is malformed or would be rewritten by a URL parser. */
export const INVALID_SERVER_URL_MESSAGE =
  "That server address isn't valid. Check it for typos and try again.";

// A host the app accepts must be exactly what every URL parser on the path
// (WHATWG, OkHttp, NSURL) connects to. Anything a parser would rewrite or read
// differently (a backslash, which OkHttp and WHATWG treat as `/`; userinfo;
// percent-encoding; whitespace; non-ASCII; an empty authority followed by
// more slashes) is refused instead of classified, so the raw authority and the
// parsed host can never disagree.
const NAME_HOST = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*\.?$/i;
const IPV6_HOST = /^\[[0-9a-f:]+(%25[a-z0-9._~-]+)?\]$/i;

/**
 * The host of an http(s) URL, lower case, without the port. IPv6 literals keep
 * their brackets. Null when there is no scheme or host, and when the authority
 * holds anything a URL parser would rewrite (see above), so a null host is
 * always refused.
 */
export function hostOfUrl(url: string): string | null {
  const trimmed = url.trim();
  // Whitespace or control characters anywhere: WHATWG strips tabs and
  // newlines inside the URL, so the host could change.
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f\\]/.test(trimmed)) return null;
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(trimmed);
  if (!m) return null;
  const authority = m[1]!;
  let host: string;
  let port: string | null = null;
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end < 0) return null;
    host = authority.slice(0, end + 1);
    const rest = authority.slice(end + 1);
    if (rest !== '') {
      if (!rest.startsWith(':')) return null;
      port = rest.slice(1);
    }
    if (!IPV6_HOST.test(host)) return null;
  } else {
    const colon = authority.indexOf(':');
    host = colon >= 0 ? authority.slice(0, colon) : authority;
    if (colon >= 0) port = authority.slice(colon + 1);
    if (!NAME_HOST.test(host)) return null;
  }
  if (port !== null && (!/^[0-9]{1,5}$/.test(port) || Number(port) > 65535 || Number(port) === 0))
    return null;
  return host.toLowerCase();
}

/** Canonical dotted-quad IPv4 (no leading zeros, octal or hex), else null. */
function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out as [number, number, number, number];
}

function isHomeIpv4([a, b]: [number, number, number, number]): boolean {
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** Eight 16-bit groups of a hex IPv6 literal (no embedded IPv4), else null. */
function parseIpv6(raw: string): number[] | null {
  let s = raw;
  if (s.startsWith('[')) {
    if (!s.endsWith(']')) return null;
    s = s.slice(1, -1);
  }
  // Zone id: `%25en0` in a URL, `%en0` bare.
  const pct = s.indexOf('%');
  if (pct >= 0) s = s.slice(0, pct);
  if (!/^[0-9a-f:]+$/.test(s)) return null;
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const group = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = group(halves[0]!);
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = group(halves[1]!);
  if (!tail || head.length + tail.length > 7) return null;
  return [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
}

function isHomeIpv6(g: number[]): boolean {
  const loopback = g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
  return loopback || (g[0]! & 0xfe00) === 0xfc00 || (g[0]! & 0xffc0) === 0xfe80;
}

/**
 * True for a host on the home network: private, loopback, link-local and
 * CGNAT/tailnet IPv4; IPv6 loopback, unique-local and link-local; `localhost`,
 * single-label names (no dot: only local DNS or a search domain resolves
 * them, e.g. `nas`) and names under .local, .lan, .home.arpa, .internal or
 * .ts.net. A name with any character outside `[a-z0-9._-]` is never home.
 */
export function isHomeNetworkHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, '');
  if (host === '') return false;
  if (host.includes(':') || host.startsWith('[')) {
    const g = parseIpv6(host);
    return g !== null && isHomeIpv6(g);
  }
  if (/^[0-9.]+$/.test(host) || /^0x/.test(host) || /^-/.test(host)) {
    const v4 = parseIpv4(host);
    return v4 !== null && isHomeIpv4(v4);
  }
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(host)) return false;
  if (host === 'localhost' || !host.includes('.')) return true;
  return HOME_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/**
 * How the app may treat a server URL: https always; http only on the home
 * network ("home-http", shown with an unencrypted-connection note); any other
 * http host is "public-http" and refused before a request is sent. "invalid"
 * (no scheme, no host, or an authority a URL parser would rewrite) is refused
 * too: use `serverUrlRefusal`, which fails closed.
 */
export function classifyServerUrl(url: string): ServerUrlSecurity {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url.trim())?.[1]?.toLowerCase();
  const host = hostOfUrl(url);
  if (!host || (scheme !== 'http' && scheme !== 'https')) return 'invalid';
  if (scheme === 'https') return 'https';
  return isHomeNetworkHost(host) ? 'home-http' : 'public-http';
}

/**
 * Why the app must not send a request to `url`, or null when it may: only
 * https and home-network http pass. The single gate every request path uses
 * (sign-in, pairing, the API client, the launch re-check).
 */
export function serverUrlRefusal(url: string): string | null {
  const kind = classifyServerUrl(url);
  if (kind === 'https' || kind === 'home-http') return null;
  return kind === 'public-http' ? PUBLIC_HTTP_MESSAGE : INVALID_SERVER_URL_MESSAGE;
}
