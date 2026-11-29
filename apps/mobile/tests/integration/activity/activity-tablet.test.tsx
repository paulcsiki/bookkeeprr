import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationRouteContext } from '@react-navigation/native';
import type { ReactNode } from 'react';
import { server } from '../../mocks/server';
import Activity from '@/screens/Activity';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, TabBarInsetProvider, type KitPlatform } from '@/components/kit';
import { useToasts } from '@/state/toastStore';
import { UNDO_MS, usePendingRemovals } from '@/api/hooks';

// Tablet landscape (>= 900 wide): the two-pane layout. The portrait test
// overrides the window through `mockSize`.
let mockSize = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockSize,
}));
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

const toasts = () => useToasts.getState().toasts;

beforeEach(async () => {
  mockSize = { width: 1180, height: 820 };
  await AsyncStorage.clear();
  useToasts.setState({ toasts: [] });
  usePendingRemovals.setState({ ids: new Set() });
});

async function renderTablet(opts?: {
  params?: { seriesId?: string; seriesTitle?: string };
  platform?: KitPlatform;
  mini?: number;
}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const withRoute = (node: ReactNode) =>
    opts?.params ? (
      <NavigationRouteContext.Provider
        value={{ key: 'activity', name: 'Activity', params: opts.params }}
      >
        {node}
      </NavigationRouteContext.Provider>
    ) : (
      node
    );
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={opts?.platform ?? 'ios'}>
            <TabBarInsetProvider value={opts?.mini ? { overlay: opts.mini } : null}>
              {withRoute(<Activity />)}
            </TabBarInsetProvider>
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

function asMember() {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 2, username: 'mira', email: null, displayName: null, role: 'user' }),
    ),
  );
}

it('queue: summary row and a list / detail split with the first download selected', async () => {
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('activity-split-right')).toBeTruthy());
  expect(screen.getByTestId('activity-split-left')).toBeTruthy();
  expect(screen.getByTestId('activity-queue-summary')).toBeTruthy();
  // The detail shows the selected row (the newest, Project Hail Mary or similar):
  // pressing another row swaps it.
  await fireEvent.press(screen.getByTestId('queue-open-1'));
  expect(within(screen.getByTestId('queue-detail')).getByText('Vinland Saga')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('queue-open-2'));
  expect(within(screen.getByTestId('queue-detail')).getByText('Saga')).toBeTruthy();
  expect(screen.getByTestId('queue-detail-pause')).toBeTruthy();
});

it('the list ends clear of the audiobook mini player', async () => {
  await renderTablet({ mini: 98 });
  await waitFor(() => expect(screen.getByTestId('activity-scroll')).toBeTruthy());
  expect(
    StyleSheet.flatten(screen.getByTestId('activity-scroll').props.contentContainerStyle)
      .paddingBottom,
  ).toBe(98 + 16);
});

it('shows the idle state with a Discover button', async () => {
  server.use(http.get('https://srv/api/downloads', () => HttpResponse.json({ downloads: [] })));
  await renderTablet();
  await waitFor(() => expect(screen.getByText('No active downloads')).toBeTruthy());
  expect(screen.getByTestId('activity-idle-discover')).toBeTruthy();
  expect(screen.getByTestId('activity-idle-add')).toBeTruthy();
});

it('blocked: banner, search again for all and the failure group rows', async () => {
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('tab-blocked')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-blocked'));
  await waitFor(() => expect(screen.getByTestId('history-row-6')).toBeTruthy());
  expect(screen.getByTestId('failure-banner')).toBeTruthy();
  expect(screen.getByTestId('btn-retry-all-failed')).toBeTruthy();
  expect(screen.getByTestId('blocked-retry-6')).toBeTruthy();
});

it('history: the aligned table lists the imports', async () => {
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('tab-history')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-history'));
  await waitFor(() => expect(screen.getByTestId('history-row-5')).toBeTruthy());
  expect(screen.getByText('RESULT')).toBeTruthy();
  expect(screen.getAllByText('Imported').length).toBeGreaterThan(0);
});

it('tasks (admin): the task cards', async () => {
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('tab-tasks')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-tasks'));
  await waitFor(() => expect(screen.getByTestId('task-row-41')).toBeTruthy());
});

it('honours the series filter: fetches that series only and shows a removable chip', async () => {
  const urls: string[] = [];
  server.use(
    http.get('https://srv/api/downloads', ({ request }) => {
      urls.push(request.url);
      return HttpResponse.json({ downloads: [] });
    }),
  );
  await renderTablet({ params: { seriesId: '12', seriesTitle: 'Berserk' } });
  await waitFor(() => expect(screen.getByTestId('activity-series-chip')).toBeTruthy());
  expect(screen.getByText('Berserk ×')).toBeTruthy();
  await waitFor(() => expect(urls.length).toBeGreaterThan(0));
  expect(urls.every((u) => u.includes('seriesId=12'))).toBe(true);
});

it('member: read-only detail, no Tasks, no More, no Retry all', async () => {
  asMember();
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('queue-detail')).toBeTruthy());
  await waitFor(() => expect(screen.queryByTestId('tab-tasks')).toBeNull());
  expect(screen.queryByTestId('queue-detail-pause')).toBeNull();
  expect(screen.queryByTestId('queue-detail-remove')).toBeNull();
  expect(screen.queryAllByTestId(/^queue-pause-/)).toHaveLength(0);
  expect(screen.queryByTestId('activity-more')).toBeNull();
  expect(screen.getByTestId('queue-detail-open-series')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('tab-blocked'));
  await waitFor(() => expect(screen.getByTestId('history-row-6')).toBeTruthy());
  expect(screen.queryByTestId('btn-retry-all-failed')).toBeNull();
  expect(screen.queryAllByTestId(/^failure-group-retry-/)).toHaveLength(0);
  expect(screen.queryByTestId('blocked-retry-6')).toBeNull();
  expect(screen.queryByTestId('blocked-remove-6')).toBeNull();
});

it('admin: remove opens the dialog, hides the row and Undo brings it back', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const deletes: string[] = [];
  server.use(
    http.delete('https://srv/api/downloads/:ref', ({ request }) => {
      deletes.push(new URL(request.url).pathname + new URL(request.url).search);
      return HttpResponse.json({ ok: true });
    }),
  );
  try {
    await renderTablet();
    await waitFor(() => expect(screen.getByTestId('queue-pause-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('queue-open-1'));
    await fireEvent.press(screen.getByTestId('queue-detail-remove'));
    await fireEvent.press(await screen.findByTestId('remove-delete-files'));
    await fireEvent.press(screen.getByTestId('remove-confirm'));
    await waitFor(() => expect(screen.queryByTestId('queue-row-1')).toBeNull());
    const undo = toasts().at(-1)!;
    expect(undo.message).toBe('Removed Vinland Saga');
    await act(async () => undo.action!.onPress());
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS + 100);
    });
    expect(deletes).toEqual([]);
    await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
  } finally {
    jest.useRealTimers();
  }
});

it('admin: pause from the detail pane posts to the row ref', async () => {
  let path = '';
  server.use(
    http.post('https://srv/api/downloads/:ref/:action', ({ request }) => {
      path = new URL(request.url).pathname;
      return HttpResponse.json({ ok: true });
    }),
  );
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('queue-open-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-open-1'));
  await fireEvent.press(screen.getByTestId('queue-detail-pause'));
  await waitFor(() => expect(path).toBe('/api/downloads/a1/pause'));
});

it('More opens the context menu with the view actions; Clear history asks first', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await renderTablet({ platform: 'android' });
    await waitFor(() => expect(screen.getByTestId('tab-history')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('tab-history'));
    await waitFor(() => expect(screen.getByTestId('activity-more')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('activity-more'));
    await fireEvent.press(await screen.findByTestId('ctx-clear-history'));
    expect(await screen.findByTestId('clear-history-confirm')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it('portrait tablet: one column, a tap opens the detail sheet', async () => {
  mockSize = { width: 834, height: 1194 };
  await renderTablet();
  await waitFor(() => expect(screen.getByTestId('queue-open-1')).toBeTruthy());
  expect(screen.queryByTestId('activity-split-right')).toBeNull();
  expect(screen.queryByTestId('queue-detail')).toBeNull();
  await fireEvent.press(screen.getByTestId('queue-open-1'));
  await waitFor(() => expect(screen.getByTestId('queue-detail-sheet')).toBeTruthy());
});

it('android: section tabs, offline banner names this tablet', async () => {
  const { useConnectivity } = jest.requireActual('@/state/connectivityStore');
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  try {
    await renderTablet({ platform: 'android' });
    await waitFor(() => expect(screen.getByTestId('activity-offline-banner')).toBeTruthy());
    expect(screen.getByText('this tablet is offline.')).toBeTruthy();
    expect(screen.getByTestId('activity-views').props.accessibilityRole).toBe('tablist');
  } finally {
    useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  }
});
