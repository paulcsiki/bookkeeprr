// Error text often echoes a request URL or header. Never let a credential in
// a query string, cookie or JSON body (ComicVine `api_key`, NYT `api-key`,
// Google Books `key`, Torznab `apikey`, MAM `mam_id`, `"password": ...`), an
// `X-Api-Key` or `Authorization` header, or URL userinfo
// (`http://user:pass@host`) reach a client. A raw `&` inside a `password=`
// value ends the redaction early: query values are expected percent-encoded.
//
// Every quantifier is bounded so the patterns stay linear: an unbounded run
// backtracks quadratically on input like "a.a.a.a..." (seconds at 200 KB).

const SECRET_NAMES =
  '\\w{0,32}api[-_]?key|x-api-key|key|passkey|token|access_token|refresh_token|id_token|auth_token|session_?token|client_id|client_secret|password|passwd|secret|mam_id|sid';
/** `name=value` after a query/cookie separator, whitespace or the start. */
const SECRET_PARAM = new RegExp(`(^|[?&;,\\s])((?:${SECRET_NAMES})=)[^&\\s#;,]{0,4096}`, 'gi');
/** Header style: `X-Api-Key: value`. */
const SECRET_HEADER = /\b(x-api-key\s{0,8}:\s{0,8})[^\s,;)]{1,4096}/gi;
/** `Authorization: Bearer <token>` / `Basic <b64>` (any scheme word). */
const AUTH_HEADER = /\b(authorization\s{0,8}:\s{0,8}(?:[a-z]{1,16}\s{1,8})?)[^\s,;)"]{1,4096}/gi;
/**
 * JSON style: `"password": "value"`. Escaped quotes inside the value are kept
 * whole; a value with no closing quote (cut off by the scan limit) is
 * redacted to the end. The run is bounded by the scan limit.
 */
const SECRET_JSON = new RegExp(
  `("(?:${SECRET_NAMES}|authorization)"\\s{0,8}:\\s{0,8}")(?:\\\\[\\s\\S]|[^"\\\\]){0,4096}("?)`,
  'gi',
);
/**
 * `scheme://userinfo@`. The userinfo run may hold a raw `@` or `/` (an
 * unencoded password); greedy matching takes it up to the LAST `@` before
 * whitespace, `?` or `#`. Whitespace ends it: URL serializers percent-encode
 * spaces, and allowing them would swallow ordinary prose ("... admin@x.com").
 */
const URL_USERINFO = /\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s?#]{0,256}@/gi;

/** Only this much of the raw text is scanned (a margin past the output cap). */
const SCAN_LIMIT = 4096;
/** Redacted messages are capped at this many characters. */
const OUTPUT_LIMIT = 2000;

/**
 * Redacts credentials (query-string and cookie secrets, `X-Api-Key` headers,
 * URL userinfo) from free text and caps the result at about 2 KB: error
 * messages are shown to people, never parsed, and a bounded input keeps the
 * regexes cheap.
 */
export function redactSecrets(raw: string): string {
  const scanned = raw.length > SCAN_LIMIT ? raw.slice(0, SCAN_LIMIT) : raw;
  const redacted = scanned
    .replace(URL_USERINFO, '$1')
    .replace(SECRET_JSON, '$1[redacted]$2')
    .replace(SECRET_HEADER, '$1[redacted]')
    .replace(AUTH_HEADER, '$1[redacted]')
    .replace(SECRET_PARAM, '$1$2[redacted]');
  return redacted.length > OUTPUT_LIMIT ? `${redacted.slice(0, OUTPUT_LIMIT)}...` : redacted;
}
