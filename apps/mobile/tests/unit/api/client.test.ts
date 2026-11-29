import { createApiClient, ApiError } from '@/api/client';
import { setLiveCreds } from '@/auth/live-session';

const goodCreds = {
  serverUrl: 'https://srv',
  token: 'tok',
  refreshToken: 'r',
  expiresAt: '2026-08-25T00:00:00Z',
  certFingerprint: null,
};

describe('apiClient', () => {
  beforeEach(() => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn();
  });

  it('attaches Authorization Bearer', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ ping: 'pong' }),
    });
    const c = createApiClient(goodCreds);
    await c.get('/api/ping');
    const call = (fetch as unknown as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect((call[1].headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('sends a FormData body as multipart, not JSON', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ releaseId: 1, downloadId: 2 }),
    });
    const form = new FormData();
    form.append('torrent', 'x');
    await createApiClient(goodCreds).post('/api/series/1/manual-grab', form);
    const [, init] = (fetch as unknown as jest.Mock).mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(init.body).toBe(form);
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('throws ApiError on non-2xx', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    });
    const c = createApiClient(goodCreds);
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
  });

  it('emits onAuthFail on 401', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({}),
    });
    const onAuthFail = jest.fn();
    const c = createApiClient(goodCreds, { onAuthFail });
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
    expect(onAuthFail).toHaveBeenCalled();
  });

  it('emits onAuthFail on a 401 for the signed-in session once the refresh is refused', async () => {
    setLiveCreds(goodCreds);
    (fetch as unknown as jest.Mock)
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: { get: () => null },
        json: async () => ({ error: 'invalid_refresh_token' }),
      });
    const onAuthFail = jest.fn();
    const c = createApiClient(goodCreds, { onAuthFail });
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
    expect(onAuthFail).toHaveBeenCalledTimes(1);
    setLiveCreds(null);
  });

  it('a late 401 from a replaced session does NOT sign out the new one', async () => {
    // The request went out with the old token; the user has signed in again.
    setLiveCreds({ ...goodCreds, token: 'new-token' });
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({}),
    });
    const onAuthFail = jest.fn();
    const c = createApiClient(goodCreds, { onAuthFail });
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
    expect(onAuthFail).not.toHaveBeenCalled();
    setLiveCreds(null);
  });

  it('a late 401 from the previous server does NOT sign out a session on another server', async () => {
    setLiveCreds({ ...goodCreds, serverUrl: 'https://other' });
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({}),
    });
    const onAuthFail = jest.fn();
    const c = createApiClient(goodCreds, { onAuthFail });
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
    expect(onAuthFail).not.toHaveBeenCalled();
    setLiveCreds(null);
  });

  it('does NOT emit onAuthFail on 403 (authorized-but-not-allowed, not a sign-out)', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    const onAuthFail = jest.fn();
    const c = createApiClient(goodCreds, { onAuthFail });
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
    expect(onAuthFail).not.toHaveBeenCalled();
  });

  it('does not emit onAuthFail on 500', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    const onAuthFail = jest.fn();
    const c = createApiClient(goodCreds, { onAuthFail });
    await expect(c.get('/api/x')).rejects.toBeInstanceOf(ApiError);
    expect(onAuthFail).not.toHaveBeenCalled();
  });

  it('resolves URL against serverUrl', async () => {
    (fetch as unknown as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
    const c = createApiClient(goodCreds);
    await c.get('/api/mobile/version');
    const call = (fetch as unknown as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe('https://srv/api/mobile/version');
  });

  it('a per-call timeoutMs replaces the 30 s ceiling (ML2-4)', async () => {
    jest.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      (fetch as unknown as jest.Mock).mockImplementation((_u: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise(() => {});
      });
      const c = createApiClient(goodCreds);
      void c.get('/api/library/rename-all', { timeoutMs: 300_000 }).catch(() => undefined);
      jest.advanceTimersByTime(31_000);
      expect(signal?.aborted).toBe(false);
      jest.advanceTimersByTime(300_000);
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
