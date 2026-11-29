import { TLS_ERROR_TEXT, transportErrorText } from '@/auth/transport-error';

/** A minimal stand-in for RN's XMLHttpRequest: the test picks the outcome. */
class FakeXhr {
  static last: FakeXhr | null = null;
  static throwOnSend = false;
  method = '';
  url = '';
  timeout = 0;
  headers: Record<string, string> = {};
  responseText: unknown = '';
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onload: (() => void) | null = null;
  sent = false;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send() {
    if (FakeXhr.throwOnSend) throw new Error('send failed');
    this.sent = true;
  }
}

const g = globalThis as unknown as { XMLHttpRequest: unknown };
let original: unknown;

beforeEach(() => {
  original = g.XMLHttpRequest;
  g.XMLHttpRequest = FakeXhr;
  FakeXhr.last = null;
  FakeXhr.throwOnSend = false;
});
afterEach(() => {
  g.XMLHttpRequest = original;
});

const URL_ = 'https://nas.lan/api/mobile/handshake';

describe('transportErrorText', () => {
  it('sends one plain GET with only an Accept header and the timeout', () => {
    void transportErrorText(URL_, 1234);
    const x = FakeXhr.last!;
    expect(x.method).toBe('GET');
    expect(x.url).toBe(URL_);
    expect(x.timeout).toBe(1234);
    expect(x.headers).toEqual({ Accept: 'application/json' });
    expect(x.sent).toBe(true);
  });

  it('returns the native error text from responseText on error', async () => {
    const p = transportErrorText(URL_, 1000);
    const x = FakeXhr.last!;
    x.responseText = 'Unable to parse TLS packet header';
    x.onerror!();
    await expect(p).resolves.toBe('Unable to parse TLS packet header');
  });

  it('returns null when the error carries no text', async () => {
    const p = transportErrorText(URL_, 1000);
    FakeXhr.last!.onerror!();
    await expect(p).resolves.toBeNull();
  });

  it('returns null when responseText throws', async () => {
    const p = transportErrorText(URL_, 1000);
    const x = FakeXhr.last!;
    Object.defineProperty(x, 'responseText', {
      get() {
        throw new Error('InvalidStateError');
      },
    });
    x.onerror!();
    await expect(p).resolves.toBeNull();
  });

  it.each(['ontimeout', 'onabort', 'onload'] as const)('returns null on %s', async (event) => {
    const p = transportErrorText(URL_, 1000);
    FakeXhr.last![event]!();
    await expect(p).resolves.toBeNull();
  });

  it('settles once: a later error does not change the result', async () => {
    const p = transportErrorText(URL_, 1000);
    const x = FakeXhr.last!;
    x.ontimeout!();
    x.responseText = 'Unable to parse TLS packet header';
    x.onerror!();
    await expect(p).resolves.toBeNull();
  });

  it('returns null when XMLHttpRequest is not available', async () => {
    g.XMLHttpRequest = undefined;
    await expect(transportErrorText(URL_, 1000)).resolves.toBeNull();
  });

  it('returns null when the request cannot be sent', async () => {
    FakeXhr.throwOnSend = true;
    await expect(transportErrorText(URL_, 1000)).resolves.toBeNull();
  });
});

describe('TLS_ERROR_TEXT', () => {
  it.each([
    // Android (OkHttp / Conscrypt)
    'java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.',
    'Unable to parse TLS packet header',
    'SSL handshake aborted: ssl=0x7b2c: I/O error during system call, Connection reset by peer',
    'Read error: ssl=0x7b2c: Failure in SSL library, usually a protocol error',
    'Handshake failed',
    'javax.net.ssl.SSLHandshakeException: Chain validation failed',
    'Unrecognized SSL message, plaintext connection?',
    // iOS (NSURLSession)
    'An SSL error has occurred and a secure connection to the server cannot be made.',
    'The certificate for this server is invalid. You might be connecting to a server that is pretending to be "nas.lan".',
    // Node / undici
    'self signed certificate in certificate chain',
    'self-signed certificate',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'unable to verify the first certificate',
    'certificate has expired',
    'wrong version number',
  ])('matches %s', (text) => {
    expect(TLS_ERROR_TEXT.test(text)).toBe(true);
  });

  it.each([
    // M4-2: the host is echoed in DNS and connect errors.
    'Unable to resolve host "ssl-nas.lan": No address associated with hostname',
    'Unable to resolve host "tls-nas": No address associated with hostname',
    'Unable to resolve host "glassless.local": No address associated with hostname',
    'Unable to resolve host "certificate.lan": No address associated with hostname',
    'Unable to resolve host "self-signed.lan": No address associated with hostname',
    'Unable to resolve host "handshake.lan": No address associated with hostname',
    'Failed to connect to ssl-nas/192.168.1.5:443',
    'Failed to connect to tls.home.arpa/192.168.1.5:443',
    'Network request failed',
    'A server with the specified hostname could not be found.',
    'Could not connect to the server.',
    'timeout',
  ])('does not match %s', (text) => {
    expect(TLS_ERROR_TEXT.test(text)).toBe(false);
  });
});
