import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { pairFromLink, PairError } from '@/auth/pair';
import { transportErrorText } from '@/auth/transport-error';

jest.mock('@/auth/transport-error', () => ({
  ...jest.requireActual('@/auth/transport-error'),
  transportErrorText: jest.fn(async () => null),
}));
const mockErrorText = transportErrorText as jest.MockedFunction<typeof transportErrorText>;

const SERVER = 'https://bk.example.com';

function handshakeOk() {
  return http.get(`${SERVER}/api/mobile/handshake`, () =>
    HttpResponse.json({
      server_version: '1.2.3',
      supported_auth_modes: ['password'],
      brand: 'bookkeeprr',
      push_enabled: false,
    }),
  );
}

describe('pairFromLink', () => {
  it('returns credentials on the happy path', async () => {
    server.use(
      handshakeOk(),
      http.post(`${SERVER}/api/mobile/exchange`, () =>
        HttpResponse.json({
          token: 'tok',
          refresh_token: 'ref',
          expires_at: '2099-01-01T00:00:00.000Z',
        }),
      ),
    );
    await expect(pairFromLink(SERVER, 'code-1', null)).resolves.toEqual({
      serverUrl: SERVER,
      token: 'tok',
      refreshToken: 'ref',
      expiresAt: '2099-01-01T00:00:00.000Z',
      certFingerprint: null,
    });
  });

  it('classifies a rejected code as expired', async () => {
    server.use(
      handshakeOk(),
      http.post(`${SERVER}/api/mobile/exchange`, () =>
        HttpResponse.json({ error: 'invalid_or_expired_code' }, { status: 401 }),
      ),
    );
    await expect(pairFromLink(SERVER, 'stale', null)).rejects.toMatchObject({ kind: 'expired' });
  });

  // The exchange shares sign-in's per-address failure budget: a 429 says how
  // long to wait (the code was not looked at, so the same QR works later).
  it('a 429 on the exchange says to wait, with the Retry-After time', async () => {
    server.use(
      handshakeOk(),
      http.post(`${SERVER}/api/mobile/exchange`, () =>
        HttpResponse.json(
          { message: 'Too many attempts' },
          { status: 429, headers: { 'Retry-After': '45' } },
        ),
      ),
    );
    await expect(pairFromLink(SERVER, 'code-1', null)).rejects.toMatchObject({
      kind: 'rate_limited',
      message: 'Too many attempts. Try again in 45 seconds.',
    });
  });

  it('classifies an unreachable server', async () => {
    server.use(http.get(`${SERVER}/api/mobile/handshake`, () => HttpResponse.error()));
    const err = await pairFromLink(SERVER, 'code-1', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PairError);
    expect((err as PairError).kind).toBe('unreachable');
    // A genuine network-level failure (no response at all) keeps the
    // "could not reach" phrasing, since the device truly never connected.
    expect((err as PairError).message).toBe(`Couldn't reach ${SERVER} from this device.`);
  });

  it('classifies a handshake HTTP error as unreachable but does not claim the server is unreachable', async () => {
    server.use(
      http.get(`${SERVER}/api/mobile/handshake`, () => new HttpResponse(null, { status: 500 })),
    );
    const err = await pairFromLink(SERVER, 'code-1', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PairError);
    // The server DID respond (with a 500), so this still resolves to
    // 'unreachable' (it drives the same "Try again" affordance), but the
    // message must not claim the device could not reach the server.
    expect((err as PairError).kind).toBe('unreachable');
    expect((err as PairError).message).toBe(`${SERVER} responded with an error (HTTP 500).`);
    expect((err as PairError).message).not.toMatch(/couldn't reach/i);
  });

  it('classifies a 200 response with a non-bookkeeprr body as unreachable, with a message that says so (regression: finding 3)', async () => {
    // A live-but-wrong address (e.g. a router's admin page) or a reverse
    // proxy/forward-auth login page intercepting the route can both answer
    // 200 with a body that is not a bookkeeprr handshake.
    server.use(
      http.get(`${SERVER}/api/mobile/handshake`, () => HttpResponse.json({ hello: 'world' })),
    );
    const err = await pairFromLink(SERVER, 'code-1', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PairError);
    expect((err as PairError).kind).toBe('unreachable');
    expect((err as PairError).message).toBe(
      `${SERVER} responded, but it doesn't look like a bookkeeprr server.`,
    );
    expect((err as PairError).message).not.toMatch(/couldn't reach/i);
  });

  it('classifies a self-signed certificate failure', async () => {
    // msw's fetch interceptor normalizes any resolver-thrown error into a
    // generic "TypeError: Failed to fetch" (the real reason lands on
    // `.cause`, not `.message`), so a thrown handler can't simulate a
    // TLS failure here. Mock fetch directly instead, the same way
    // ServerUrl.tsx's own test simulates this exact scenario.
    const originalFetch = globalThis.fetch;
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('self signed certificate in certificate chain'));
    try {
      await expect(pairFromLink(SERVER, 'code-1', null)).rejects.toMatchObject({ kind: 'tls' });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('recovers the hidden native TLS error on a device (M4-1)', async () => {
    // RN's fetch only says "Network request failed"; the XHR recovery gives
    // the native text, the same probe the address screen uses.
    const originalFetch = globalThis.fetch;
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    mockErrorText.mockResolvedValueOnce(
      'java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.',
    );
    try {
      await expect(pairFromLink(SERVER, 'code-1', null)).rejects.toMatchObject({ kind: 'tls' });
      expect(mockErrorText).toHaveBeenCalledWith(`${SERVER}/api/mobile/handshake`, 15_000);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('a DNS failure for a host containing "ssl" stays unreachable (M4-2)', async () => {
    const originalFetch = globalThis.fetch;
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    mockErrorText.mockResolvedValueOnce(
      'Unable to resolve host "ssl-nas.lan": No address associated with hostname',
    );
    try {
      await expect(pairFromLink(SERVER, 'code-1', null)).rejects.toMatchObject({
        kind: 'unreachable',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('classifies a server error during exchange as unknown', async () => {
    server.use(
      handshakeOk(),
      http.post(`${SERVER}/api/mobile/exchange`, () => new HttpResponse(null, { status: 500 })),
    );
    const err = await pairFromLink(SERVER, 'code-1', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PairError);
    expect((err as PairError).kind).toBe('unknown');
    // The server deletes the pairing code up front (double-spend
    // protection), so it is already burned by the time an unknown failure
    // surfaces here. The message must point at refreshing the QR code, not
    // at blindly retrying with the same (now-dead) code.
    expect((err as PairError).message).toMatch(/refresh the qr code/i);
  });

  it('shows the server reason when the exchange is refused (temporary password, disabled)', async () => {
    server.use(
      handshakeOk(),
      http.post(`${SERVER}/api/mobile/exchange`, () =>
        HttpResponse.json(
          {
            error: 'must_change_password',
            message: 'Change your temporary password in the web app first, then sign in again.',
          },
          { status: 403 },
        ),
      ),
    );
    const err = await pairFromLink(SERVER, 'code-1', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PairError);
    // The code is spent, so the scanner must offer a fresh one.
    expect((err as PairError).kind).toBe('unknown');
    expect((err as PairError).message).toMatch(/temporary password/i);
  });

  it('passes a trusted fingerprint through to the stored credentials', async () => {
    server.use(
      handshakeOk(),
      http.post(`${SERVER}/api/mobile/exchange`, () =>
        HttpResponse.json({
          token: 'tok',
          refresh_token: 'ref',
          expires_at: '2099-01-01T00:00:00.000Z',
        }),
      ),
    );
    const creds = await pairFromLink(SERVER, 'code-1', 'aa:bb:cc');
    expect(creds.certFingerprint).toBe('aa:bb:cc');
  });
});
