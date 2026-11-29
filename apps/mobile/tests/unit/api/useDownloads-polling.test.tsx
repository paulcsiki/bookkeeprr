import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContext } from '@react-navigation/native';
import { AuthProvider } from '@/auth/AuthContext';
import { useDownloads } from '@/api/hooks/useDownloads';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

let fetchMock: jest.Mock;
// Every AppState listener (the provider's token refresh-ahead check too).
let appStateCbs: ((s: string) => void)[] = [];

beforeEach(() => {
  fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ downloads: [] }),
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  appStateCbs = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
    appStateCbs.push(cb as (s: string) => void);
    return { remove: jest.fn() } as never;
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function wrapperWith(nav?: unknown) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    const inner = (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    return nav ? (
      <NavigationContext.Provider value={nav as never}>{inner}</NavigationContext.Provider>
    ) : (
      inner
    );
  };
}

const downloadCalls = () =>
  fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/downloads')).length;

it('polls while focused and active, and stops while the app is in the background', async () => {
  jest.useFakeTimers();
  const { result } = await renderHook(() => useDownloads(), { wrapper: wrapperWith() });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const first = downloadCalls();
  await act(async () => {
    jest.advanceTimersByTime(5_100);
  });
  await waitFor(() => expect(downloadCalls()).toBeGreaterThan(first));
  await act(async () => appStateCbs.forEach((cb) => cb('background')));
  const atBackground = downloadCalls();
  await act(async () => {
    jest.advanceTimersByTime(20_000);
  });
  expect(downloadCalls()).toBe(atBackground);
});

it('loads once but does not poll while its screen is not focused', async () => {
  jest.useFakeTimers();
  const nav = {
    isFocused: () => false,
    addListener: () => () => {},
  };
  const { result } = await renderHook(() => useDownloads(), { wrapper: wrapperWith(nav) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const loaded = downloadCalls();
  await act(async () => {
    jest.advanceTimersByTime(20_000);
  });
  expect(downloadCalls()).toBe(loaded);
});
