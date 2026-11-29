// React Native's `fetch` (whatwg-fetch over XMLHttpRequest with a blob
// response) rejects every transport failure with the same
// `TypeError('Network request failed')`, so a TLS failure can't be told apart
// from a refused connection. RN's XMLHttpRequest keeps the native error text
// in `responseText` when the response type is text, so one plain XHR to the
// same URL recovers it ("Unable to parse TLS packet header", "Trust anchor for
// certification path not found.", "An SSL error has occurred ...").

/**
 * Native error text that means a TLS or certificate failure.
 *
 * Native messages can echo the host (Android: `Unable to resolve host
 * "ssl-nas.lan": ...`), so a bare `SSL` or `certificate` substring is not
 * enough. Every alternative needs a character a host name can't hold (a
 * space, `=` or `_`) or a Java package prefix, so a host never matches.
 */
export const TLS_ERROR_TEXT = new RegExp(
  [
    // "An SSL error has occurred", "SSL handshake aborted", "Unable to parse
    // TLS packet header", "Unrecognized SSL message", "Failure in SSL library"
    '\\b(?:SSL|TLS) (?:error|handshake|packet|message|library|alert|protocol|connection)',
    // "Read error: ssl=0x7b...: ..."
    'ssl=0x',
    // Node / undici: "self signed certificate", "SELF_SIGNED_CERT_IN_CHAIN"
    'self[-_ ]signed[ _]cert',
    // "Trust anchor for certification path not found."
    'trust anchor',
    ' certification path',
    // iOS "The certificate for this server is invalid", Node "unable to verify
    // the first certificate", "certificate has expired"
    '(?:^|\\s)certificates?(?:\\s|$|[,:;]|\\.(?:\\s|$))',
    'javax\\.net\\.ssl\\.',
    'java\\.security\\.cert\\.',
    'wrong version number',
    'plaintext connection',
    'handshake failed',
    'secure connection',
  ].join('|'),
  'i',
);

/**
 * The native error text of a failed GET to `url`, or null when it is not
 * available (no XHR, the request timed out, or it succeeded this time).
 */
export function transportErrorText(url: string, timeoutMs: number): Promise<string | null> {
  if (typeof XMLHttpRequest === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: string | null) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url);
      xhr.timeout = timeoutMs;
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.onerror = () => {
        let text: string | null = null;
        try {
          text = typeof xhr.responseText === 'string' && xhr.responseText ? xhr.responseText : null;
        } catch {
          /* responseText unavailable */
        }
        finish(text);
      };
      xhr.ontimeout = () => finish(null);
      xhr.onabort = () => finish(null);
      xhr.onload = () => finish(null);
      xhr.send();
    } catch {
      finish(null);
    }
  });
}
