import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';

// QueueRow/HistoryRow call useAuth() for the image auth header — wrap in
// AuthProvider and stub the token store so it resolves without secure storage.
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

const mockDownloads = jest.fn();
const mockDelMutate = jest.fn();
const mockDeferred = jest.fn();
jest.mock('@/api/hooks', () => {
  const idle = () => ({ mutate: jest.fn(), isPending: false });
  return {
    useDownloads: () => mockDownloads(),
    useDeleteDownload: () => ({ mutate: mockDelMutate }),
    useRetryDownload: idle,
    useRetryFailedDownloads: idle,
    useRetryRows: () => ({ retryRows: jest.fn(), pending: false }),
    useMe: () => ({ data: { role: 'admin' } }),
    useJobs: () => ({ data: [], isLoading: false, isError: false, refetch: jest.fn() }),
    usePendingRemovals: (sel: (s: { ids: Set<number> }) => unknown) => sel({ ids: new Set() }),
    usePauseDownload: idle,
    usePauseAll: idle,
    useClearHistory: idle,
    useRunImport: idle,
    useDeferredRemove: () => mockDeferred,
  };
});
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: jest.fn(),
    getParent: () => undefined,
    addListener: () => () => undefined,
    setParams: jest.fn(),
    canGoBack: () => true,
  }),
}));

// Default phone layout (portrait). The tablet test overrides this flag.
// `mock`-prefixed so babel-jest-hoist allows it inside the factory.
let mockLandscape = false;
jest.mock('@/responsive/useLayout', () => ({
  useLayout: () => ({
    isLandscape: mockLandscape,
    isTablet: mockLandscape,
    twoPane: mockLandscape,
  }),
}));

import Activity from '@/screens/Activity';

const DL = {
  id: 5,
  qbtHash: 'hash-5',
  status: 'downloading' as const,
  addedAt: '2026-06-10T00:00:00Z',
  title: 'Berserk v1',
  progress: 0.5,
};
function setOffline() {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
}
function renderActivity() {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <Activity />
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockLandscape = false;
  mockDelMutate.mockClear();
  mockDeferred.mockClear();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  useToasts.setState({ toasts: [] });
  mockDownloads.mockReturnValue({
    data: { downloads: [DL] },
    refetch: jest.fn(),
    dataUpdatedAt: 0,
  });
});

it('offline + no cache: shows the offline card, not the loading text', async () => {
  setOffline();
  mockDownloads.mockReturnValue({
    data: undefined,
    isLoading: true,
    refetch: jest.fn(),
    dataUpdatedAt: 0,
  });
  await renderActivity();
  await waitFor(() => expect(screen.getByText("You're offline")).toBeTruthy());
  expect(screen.queryByTestId('activity-loading')).toBeNull();
});

it('offline (phone): shows the offline banner and the remove confirm is gated', async () => {
  setOffline();
  await renderActivity();
  await waitFor(() => expect(screen.getByTestId('activity-offline-banner')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-open-5'));
  await fireEvent.press(screen.getByTestId('queue-detail-remove'));
  await fireEvent.press(await screen.findByTestId('remove-confirm', {}, { timeout: 3000 }));
  expect(mockDeferred).not.toHaveBeenCalled();
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
});

it('offline (tablet-landscape): the detail pane remove confirm is gated + toasts', async () => {
  mockLandscape = true;
  setOffline();
  await renderActivity();
  await waitFor(() => expect(screen.getByTestId('activity-split')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-detail-remove'));
  await fireEvent.press(await screen.findByTestId('remove-confirm'));
  expect(mockDeferred).not.toHaveBeenCalled();
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
});

it('online (phone): confirming remove hands the row to the deferred remove', async () => {
  await renderActivity();
  await waitFor(() => expect(screen.getByTestId('queue-open-5')).toBeTruthy());
  expect(screen.queryByTestId('activity-offline-banner')).toBeNull();
  await fireEvent.press(screen.getByTestId('queue-open-5'));
  await fireEvent.press(screen.getByTestId('queue-detail-remove'));
  await fireEvent.press(await screen.findByTestId('remove-confirm', {}, { timeout: 3000 }));
  expect(mockDeferred).toHaveBeenCalledWith([expect.objectContaining({ id: 5 })], {
    deleteFiles: true,
    label: 'Download #5',
  });
});
