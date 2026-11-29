/**
 * MP3-2: a home-network host typed without a scheme tries https first. Only a
 * TLS or certificate failure (not a timeout or a refusal) falls back to http,
 * and the result says https failed so the screen can say so. A public host
 * typed without a scheme stays https-only.
 */
import { probeTypedServer } from '@/auth/native-sign-in';
import { transportErrorText } from '@/auth/transport-error';

jest.mock('@/auth/transport-error', () => ({
  transportErrorText: jest.fn(async () => null),
  TLS_ERROR_TEXT: jest.requireActual('@/auth/transport-error').TLS_ERROR_TEXT,
}));
const mockErrorText = transportErrorText as jest.MockedFunction<typeof transportErrorText>;

const HANDSHAKE = {
  brand: 'bookkeeprr',
  server_version: '1.2.0',
  supported_auth_modes: ['password'],
  setup_required: false,
  admin_exists: true,
};

let fetchSpy: jest.SpyInstance;
beforeEach(() => {
  fetchSpy = jest.spyOn(global, 'fetch');
  mockErrorText.mockReset();
  mockErrorText.mockResolvedValue(null);
});
afterEach(() => fetchSpy.mockRestore());

const ok = () => new Response(JSON.stringify(HANDSHAKE), { status: 200 });
// What RN's fetch actually throws for every transport failure.
const rnFailure = () => new TypeError('Network request failed');
const urls = () => fetchSpy.mock.calls.map((c) => String(c[0]));

it('typed home host whose https fails with a TLS error falls back to http', async () => {
  fetchSpy.mockRejectedValueOnce(rnFailure()).mockResolvedValueOnce(ok());
  // The native error text of the https attempt (Android, https to an http port).
  mockErrorText.mockResolvedValueOnce('Unable to parse TLS packet header');
  const r = await probeTypedServer('192.168.1.10:8787');
  expect(urls()).toEqual([
    'https://192.168.1.10:8787/api/mobile/handshake',
    'http://192.168.1.10:8787/api/mobile/handshake',
  ]);
  expect(r).toMatchObject({ url: 'http://192.168.1.10:8787', httpsFailed: true });
  expect(r.result.ok).toBe(true);
});

it('a fetch error that already names the TLS failure needs no diagnostic', async () => {
  fetchSpy
    .mockRejectedValueOnce(
      new Error('An SSL error has occurred and a secure connection cannot be made.'),
    )
    .mockResolvedValueOnce(ok());
  const r = await probeTypedServer('nas:8787');
  expect(r).toMatchObject({ url: 'http://nas:8787', httpsFailed: true });
  expect(mockErrorText).not.toHaveBeenCalled();
});

it('typed home host that refuses the connection stays on https (no http retry)', async () => {
  fetchSpy.mockRejectedValueOnce(rnFailure());
  mockErrorText.mockResolvedValueOnce('Failed to connect to /192.168.1.10:8787');
  const r = await probeTypedServer('192.168.1.10:8787');
  expect(urls()).toEqual(['https://192.168.1.10:8787/api/mobile/handshake']);
  expect(r).toMatchObject({ url: 'https://192.168.1.10:8787', httpsFailed: false });
  expect(r.result).toMatchObject({ ok: false, kind: 'unreachable' });
});

it('typed home host whose https times out stays on https (no http retry)', async () => {
  jest.useFakeTimers();
  try {
    fetchSpy.mockImplementationOnce(
      (_url: unknown, init?: RequestInit) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new Error('Aborted')));
        }),
    );
    const p = probeTypedServer('nas.local:8787');
    await jest.advanceTimersByTimeAsync(16_000);
    const r = await p;
    expect(urls()).toEqual(['https://nas.local:8787/api/mobile/handshake']);
    expect(r.result).toMatchObject({ ok: false, kind: 'unreachable' });
    // A timeout is never diagnosed as TLS.
    expect(mockErrorText).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('typed home host: TLS error on https and http also fails keeps the certificate result', async () => {
  fetchSpy.mockRejectedValueOnce(rnFailure()).mockRejectedValueOnce(rnFailure());
  mockErrorText
    .mockResolvedValueOnce('Trust anchor for certification path not found.')
    .mockResolvedValueOnce('Failed to connect to /192.168.1.10:8787');
  const r = await probeTypedServer('192.168.1.10:8787');
  expect(r).toMatchObject({ url: 'https://192.168.1.10:8787', httpsFailed: false });
  expect(r.result).toMatchObject({ ok: false, kind: 'tls' });
});

it('typed public host stays https-only even on a TLS error', async () => {
  fetchSpy.mockRejectedValueOnce(new Error('SSL handshake failed'));
  const r = await probeTypedServer('bookkeeprr.example.com');
  expect(urls()).toEqual(['https://bookkeeprr.example.com/api/mobile/handshake']);
  expect(r).toMatchObject({ url: 'https://bookkeeprr.example.com', httpsFailed: false });
  expect(r.result).toMatchObject({ ok: false, kind: 'tls' });
});

it('an explicit https:// is never downgraded', async () => {
  fetchSpy.mockRejectedValueOnce(new Error('SSL handshake failed'));
  const r = await probeTypedServer('https://192.168.1.10:8787');
  expect(urls()).toEqual(['https://192.168.1.10:8787/api/mobile/handshake']);
  expect(r.httpsFailed).toBe(false);
});

it('an https success needs no fallback', async () => {
  fetchSpy.mockResolvedValueOnce(ok());
  const r = await probeTypedServer('192.168.1.10:8787');
  expect(r).toMatchObject({ url: 'https://192.168.1.10:8787', httpsFailed: false });
  expect(r.result.ok).toBe(true);
});
