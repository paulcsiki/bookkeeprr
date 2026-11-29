// ProgressQueueFlusher sends the offline progress queue on sign-in, on every
// app foreground and when the connection comes back, for the signed-in
// account only, then refreshes the progress-derived views.
import { act, render, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/auth/AuthContext';
import { ProgressQueueFlusher } from '@/features/reader/ProgressQueueFlusher';
import { useConnectivity } from '@/state/connectivityStore';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
      userId: 7,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const mockFlush = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  flushQueuedProgress: (...args: unknown[]) => mockFlush(...args),
}));

const mockMigrate = jest.fn();
jest.mock('@/features/reader/lib/offline-queue', () => ({
  migrateLegacyQueue: (...args: unknown[]) => mockMigrate(...args),
}));

let mockMe: { id: number } | undefined = { id: 7 };
jest.mock('@/api/hooks/useMe', () => ({ useMe: () => ({ data: mockMe }) }));

// Every AppState listener (the auth provider's refresh-ahead check too).
let appStateCbs: ((s: string) => void)[] = [];
const appStateCb = (s: string) => appStateCbs.forEach((cb) => cb(s));

beforeEach(() => {
  mockFlush.mockReset();
  mockFlush.mockResolvedValue({ flushed: 0, remaining: 0 });
  mockMigrate.mockReset();
  mockMigrate.mockResolvedValue(undefined);
  mockMe = { id: 7 };
  appStateCbs = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
    appStateCbs.push(cb as (s: string) => void);
    return { remove: jest.fn() } as never;
  });
});

afterEach(() => jest.restoreAllMocks());

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const spy = jest.spyOn(qc, 'invalidateQueries');
  await render(
    <AuthProvider>
      <QueryClientProvider client={qc}>
        <ProgressQueueFlusher />
      </QueryClientProvider>
    </AuthProvider>,
  );
  return spy;
}

it('flushes once signed in, for the signed-in account and server', async () => {
  await mount();
  await waitFor(() => expect(mockFlush).toHaveBeenCalledTimes(1));
  // The account pinned to these credentials, not a cached identity.
  const [creds, opts] = mockFlush.mock.calls[0] as [{ serverUrl: string }, { userId: number }];
  expect(creds.serverUrl).toBe('https://srv');
  expect(opts.userId).toBe(7);
});

it('adopts old-format queued writes for this account before the first flush', async () => {
  await mount();
  await waitFor(() => expect(mockFlush).toHaveBeenCalledTimes(1));
  expect(mockMigrate).toHaveBeenCalledWith({ serverUrl: 'https://srv', userId: 7 });
  expect(mockMigrate.mock.invocationCallOrder[0]).toBeLessThan(
    mockFlush.mock.invocationCallOrder[0]!,
  );
});

it('waits until it knows who is signed in', async () => {
  // Credentials from an older build carry no account id until /me answers.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { tokenStore } = require('@/auth/token-store') as {
    tokenStore: { load: jest.Mock };
  };
  tokenStore.load.mockResolvedValueOnce({
    serverUrl: 'https://srv',
    token: 't',
    refreshToken: 'r',
    expiresAt: '2999-01-01T00:00:00Z',
    certFingerprint: null,
  });
  mockMe = undefined;
  await mount();
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockFlush).not.toHaveBeenCalled();
});

it('flushes again when the app comes to the foreground', async () => {
  await mount();
  await waitFor(() => expect(mockFlush).toHaveBeenCalledTimes(1));
  await act(async () => {
    appStateCb('background');
  });
  expect(mockFlush).toHaveBeenCalledTimes(1);
  await act(async () => {
    appStateCb('active');
  });
  expect(mockFlush).toHaveBeenCalledTimes(2);
});

it('flushes when the connection comes back, not while offline', async () => {
  await mount();
  await waitFor(() => expect(mockFlush).toHaveBeenCalledTimes(1));
  await act(async () => {
    useConnectivity.setState({ serverReachable: false });
  });
  await act(async () => {
    appStateCb('active'); // offline: nothing to send to
  });
  expect(mockFlush).toHaveBeenCalledTimes(1);
  await act(async () => {
    useConnectivity.setState({ serverReachable: true });
  });
  expect(mockFlush).toHaveBeenCalledTimes(2);
});

it('refreshes Continue reading, series and library after sending something', async () => {
  mockFlush.mockResolvedValue({ flushed: 2, remaining: 0 });
  const spy = await mount();
  await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['continue-reading'] }));
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series'] });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] });
});

it('refreshes nothing when nothing was sent', async () => {
  const spy = await mount();
  await waitFor(() => expect(mockFlush).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve();
  });
  expect(spy).not.toHaveBeenCalled();
});
