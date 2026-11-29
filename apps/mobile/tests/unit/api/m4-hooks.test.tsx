import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { useChangelogSeen } from '@/api/hooks/useChangelogSeen';
import { http, HttpResponse } from 'msw';
import { LATEST_MOBILE_APP } from '@bookkeeprr/logic';
import { storeUrlFor, useUpdateAvailable } from '@/api/hooks/useUpdateAvailable';
import { AppConfig } from '@/lib/appConfig';
import { server } from '../../mocks/server';
import { useAuth, AuthProvider } from '@/auth/AuthContext';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));
const wrapper = ({ children }: { children: React.ReactNode }) => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
};

it('useChangelogSeen returns lastSeen and markSeen', async () => {
  const useBoth = () => {
    const auth = useAuth();
    const cs = useChangelogSeen();
    return { auth, cs };
  };
  const { result } = await renderHook(useBoth, { wrapper });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  // After hydration the server returns null (MSW default)
  await waitFor(() => expect(result.current.cs.isLoading).toBe(false));
  expect(result.current.cs.lastSeen).toBeNull();
  // markSeen fires a POST and caches the version
  await result.current.cs.mutateAsync('0.1.0');
});

// MP-6: the prompt compares the app with the newest store build
// (`app_latest`), never with the server's own version.
describe('useUpdateAvailable', () => {
  const version = (body: Record<string, unknown>) =>
    server.use(http.get('https://srv/api/mobile/version', () => HttpResponse.json(body)));

  it('no banner when the server does not report app_latest', async () => {
    version({ current: '99.0.0', min_supported: '0.1.0' });
    const { result } = await renderHook(() => useUpdateAvailable(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.latest).toBeNull();
    expect(result.current.available).toBe(false);
  });

  it('a newer server alone is not an update', async () => {
    version({ current: '99.0.0', min_supported: '0.1.0', app_latest: AppConfig.version });
    const { result } = await renderHook(() => useUpdateAvailable(), { wrapper });
    await waitFor(() => expect(result.current.latest).toBe(AppConfig.version));
    expect(result.current.available).toBe(false);
  });

  it('an older app than app_latest gets the banner and the store link', async () => {
    version({
      current: '0.1.0',
      min_supported: '0.1.0',
      app_latest: '99.0.0',
      app_store_url: 'https://apps.apple.com/app/x',
      play_store_url: 'https://play.google.com/store/apps/details?id=x',
    });
    const { result } = await renderHook(() => useUpdateAvailable(), { wrapper });
    await waitFor(() => expect(result.current.available).toBe(true));
    expect(result.current.storeUrl).toBe(
      storeUrlFor({
        app_store_url: 'https://apps.apple.com/app/x',
        play_store_url: 'https://play.google.com/store/apps/details?id=x',
      }),
    );
  });
});

it('storeUrlFor picks the store per platform, with the built-in links as fallback', () => {
  const v = {
    app_store_url: 'https://apps.apple.com/a',
    play_store_url: 'https://play.google.com/p',
  };
  expect(storeUrlFor(v, 'ios')).toBe('https://apps.apple.com/a');
  expect(storeUrlFor(v, 'android')).toBe('https://play.google.com/p');
  expect(storeUrlFor(undefined, 'ios')).toBe(LATEST_MOBILE_APP.appStoreUrl);
  expect(storeUrlFor(undefined, 'android')).toBe(LATEST_MOBILE_APP.playStoreUrl);
});
