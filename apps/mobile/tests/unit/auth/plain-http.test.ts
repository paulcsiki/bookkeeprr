/**
 * MP-12: plain http only on the home network. A public http server is refused
 * before any request is sent, on every path that talks to a server.
 */
import { createApiClient, InsecureServerError } from '@/api/client';
import { NativeAuthError, probeServer, signInWithPassword } from '@/auth/native-sign-in';
import { pairFromLink, PairError } from '@/auth/pair';
import { useConnectivity } from '@/state/connectivityStore';

const MSG = 'Use https for servers outside your home network';
const PUBLIC = 'http://bookkeeprr.example.com';

let fetchSpy: jest.SpyInstance;
beforeEach(() => {
  fetchSpy = jest.spyOn(global, 'fetch');
  useConnectivity.setState({ deviceOnline: true, serverReachable: true, lastPingAt: 0 });
});
afterEach(() => fetchSpy.mockRestore());

const creds = (serverUrl: string) => ({
  serverUrl,
  token: 'tok',
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
});

it('the API client refuses a public http server without a request, a sign-out or an offline flip', async () => {
  const onAuthFail = jest.fn();
  const c = createApiClient(creds(PUBLIC), { onAuthFail });
  await expect(c.get('/api/mobile/me')).rejects.toBeInstanceOf(InsecureServerError);
  await expect(c.get('/api/mobile/me')).rejects.toThrow(MSG);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(onAuthFail).not.toHaveBeenCalled();
  expect(useConnectivity.getState().serverReachable).toBe(true);
});

it('the API client still talks to a home-network http server', async () => {
  fetchSpy.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));
  await createApiClient(creds('http://192.168.1.5:8787')).get('/api/ping');
  expect(fetchSpy).toHaveBeenCalledWith('http://192.168.1.5:8787/api/ping', expect.anything());
});

it('the onboarding probe refuses a public http server before any request', async () => {
  const r = await probeServer(PUBLIC);
  expect(r).toEqual({ ok: false, kind: 'insecure', message: MSG });
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('password sign-in refuses a public http server before sending the password', async () => {
  await expect(signInWithPassword('http://8.8.8.8', 'a@b.c', 'pw', null)).rejects.toMatchObject({
    kind: 'insecure',
    message: MSG,
  });
  await expect(signInWithPassword('http://8.8.8.8', 'a@b.c', 'pw', null)).rejects.toBeInstanceOf(
    NativeAuthError,
  );
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('QR pairing refuses a public http server before redeeming the code', async () => {
  await expect(pairFromLink(PUBLIC, 'code', null)).rejects.toBeInstanceOf(PairError);
  await expect(pairFromLink(PUBLIC, 'code', null)).rejects.toThrow(MSG);
  expect(fetchSpy).not.toHaveBeenCalled();
});
