export type CallbackResult = { ok: true; exchangeCode: string } | { ok: false; error: string };

// Deliberately parsed with string/regex, NOT `new URL`. React Native's
// built-in URL is an incomplete polyfill that parses custom schemes like
// `bookkeeprr://auth/callback` inconsistently (hostname/pathname/searchParams
// come out wrong on-device), which silently broke the auth callback on iOS
// while passing under Node in jest. String parsing behaves identically
// everywhere.
export function parseCallback(url: string): CallbackResult {
  if (typeof url !== 'string' || url.length === 0) return { ok: false, error: 'malformed url' };
  if (!url.startsWith('bookkeeprr://')) return { ok: false, error: 'unexpected scheme' };
  // Accept bookkeeprr://auth/callback and bookkeeprr:///auth/callback, with or
  // without a trailing slash, terminated by a query/fragment or end of string.
  if (!/^bookkeeprr:\/\/\/?auth\/callback\/?(?=[?#]|$)/.test(url)) {
    return { ok: false, error: 'unexpected deep-link path' };
  }
  const match = /[?&]exchange=([^&#]+)/.exec(url);
  if (!match) return { ok: false, error: 'missing exchange code' };
  return { ok: true, exchangeCode: decodeURIComponent(match[1]!) };
}

export type PairLinkResult =
  { ok: true; serverUrl: string; code: string } | { ok: false; error: string };

/**
 * Parse the QR payload the webapp renders:
 *   bookkeeprr://pair?u=<url-encoded server url>&c=<pairing code>
 *
 * Same string/regex discipline as parseCallback above, and for the same
 * reason: RN's URL polyfill mis-parses custom schemes on-device.
 */
export function parsePairLink(url: string): PairLinkResult {
  if (typeof url !== 'string' || url.length === 0) return { ok: false, error: 'malformed url' };
  if (!url.startsWith('bookkeeprr://')) return { ok: false, error: 'unexpected scheme' };
  if (!/^bookkeeprr:\/\/\/?pair\/?(?=[?#]|$)/.test(url)) {
    return { ok: false, error: 'unexpected deep-link path' };
  }
  // Extract only from the portion before the fragment: a `#` in a fragment can
  // contain its own `?`/`&`-shaped junk (e.g. a nested route with its own
  // query-like syntax), and the unanchored [?&] delimiter can't otherwise tell
  // that apart from a real query delimiter.
  const hashIndex = url.indexOf('#');
  const query = hashIndex === -1 ? url : url.slice(0, hashIndex);

  const rawUrl = /[?&]u=([^&#]+)/.exec(query);
  if (!rawUrl) return { ok: false, error: 'missing server url' };
  const rawCode = /[?&]c=([^&#]+)/.exec(query);
  if (!rawCode) return { ok: false, error: 'missing pairing code' };

  let serverUrl: string;
  try {
    serverUrl = decodeURIComponent(rawUrl[1]!);
  } catch {
    return { ok: false, error: 'malformed encoding' };
  }
  if (!/^https?:\/\/\S+$/i.test(serverUrl)) return { ok: false, error: 'unsupported server url' };

  let code: string;
  try {
    code = decodeURIComponent(rawCode[1]!);
  } catch {
    return { ok: false, error: 'malformed encoding' };
  }

  return { ok: true, serverUrl, code };
}
