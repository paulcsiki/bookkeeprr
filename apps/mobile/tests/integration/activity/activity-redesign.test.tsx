import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState } from 'react';
import { NavigationRouteContext } from '@react-navigation/native';
import { server } from '../../mocks/server';
import Activity from '@/screens/Activity';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useToasts } from '@/state/toastStore';
import { useConnectivity } from '@/state/connectivityStore';
import { UNDO_MS, usePendingRemovals } from '@/api/hooks';
import { fixtureDownloads } from '../../mocks/fixtures';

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

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
    canGoBack: () => true,
    getParent: () => undefined,
    addListener: () => () => undefined,
    setParams: jest.fn(),
  }),
}));

function asMember() {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 2, username: 'mira', email: null, displayName: null, role: 'user' }),
    ),
  );
}

async function renderActivity(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <Activity />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
}

const toasts = () => useToasts.getState().toasts;

beforeEach(async () => {
  await AsyncStorage.clear();
  useToasts.setState({ toasts: [] });
  usePendingRemovals.setState({ ids: new Set() });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  mockNavigate.mockClear();
});

it('admin: four views with counts, summary line and paused/stalling states', async () => {
  await renderActivity();
  await waitFor(() => expect(screen.getByTestId('tab-tasks')).toBeTruthy());
  expect(screen.getByTestId('tab-downloading').props.accessibilityLabel).toBe('Queue 6');
  // Moving rows come first: Vinland Saga (downloading) heads the queue.
  expect(screen.getAllByTestId(/^queue-row-/)[0]!.props.testID).toBe('queue-row-1');
  expect(screen.getByTestId('tab-blocked').props.accessibilityLabel).toBe('Blocked 3');
  expect(screen.getByTestId('activity-summary')).toBeTruthy();
  expect(screen.getByTestId('queue-pause-2').props.accessibilityLabel).toBe('Resume Saga');
  expect(screen.getByText('Stalling')).toBeTruthy();
  expect(screen.getByText('No data right now · 0 seeders')).toBeTruthy();
  // Importing Suwayomi chapter: no pause button.
  expect(screen.queryByTestId('queue-pause-10')).toBeNull();
  expect(screen.getByTestId('queue-pause-1')).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByTestId('tab-tasks').props.accessibilityLabel).toBe('Tasks 2'),
  );
  await fireEvent.press(screen.getByTestId('tab-tasks'));
  await waitFor(() => expect(screen.getByTestId('task-row-41')).toBeTruthy());
  expect(screen.getByText('Rename all')).toBeTruthy();
  expect(screen.getByText('ECONNREFUSED 10.0.0.14:9696')).toBeTruthy();
});

it('member: read-only, no Tasks, no pause, no remove, no More', async () => {
  asMember();
  await renderActivity();
  await waitFor(() => expect(screen.queryByTestId('queue-pause-1')).toBeNull());
  expect(screen.queryByTestId('tab-tasks')).toBeNull();
  expect(screen.queryByTestId('activity-more')).toBeNull();
  await fireEvent.press(screen.getByTestId('tab-blocked'));
  await waitFor(() => expect(screen.getByTestId('history-row-6')).toBeTruthy());
  expect(screen.queryByTestId('blocked-retry-6')).toBeNull();
  expect(screen.queryByTestId('blocked-remove-6')).toBeNull();
  expect(screen.queryByTestId('btn-retry-all-failed')).toBeNull();
});

it('pause posts to the row ref and toasts', async () => {
  let path = '';
  server.use(
    http.post('https://srv/api/downloads/:ref/:action', ({ request }) => {
      path = new URL(request.url).pathname;
      return HttpResponse.json({ ok: true });
    }),
  );
  await renderActivity();
  await waitFor(() => expect(screen.getByTestId('queue-pause-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-pause-1'));
  await waitFor(() => expect(path).toBe('/api/downloads/a1/pause'));
  await waitFor(() => expect(toasts().map((t) => t.message)).toContain('Paused Vinland Saga'));
  // The paused row resumes.
  await fireEvent.press(screen.getByTestId('queue-pause-2'));
  await waitFor(() => expect(path).toBe('/api/downloads/b2/resume'));
});

it('remove: confirm with keep-files, row hides, Undo cancels the DELETE', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const deletes: string[] = [];
  server.use(
    http.delete('https://srv/api/downloads/:ref', ({ request }) => {
      deletes.push(new URL(request.url).pathname + new URL(request.url).search);
      return HttpResponse.json({ ok: true });
    }),
  );
  try {
    await renderActivity();
    await waitFor(() => expect(screen.getByTestId('queue-pause-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('queue-open-1'));
    await fireEvent.press(screen.getByTestId('queue-detail-remove'));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByTestId('remove-delete-files'));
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

    // Again, this time let it expire: the DELETE carries deleteFiles=false.
    await fireEvent.press(screen.getByTestId('queue-open-1'));
    await fireEvent.press(screen.getByTestId('queue-detail-remove'));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByTestId('remove-delete-files'));
    await fireEvent.press(screen.getByTestId('remove-confirm'));
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS + 100);
    });
    await waitFor(() => expect(deletes).toEqual(['/api/downloads/a1?deleteFiles=false']));
  } finally {
    jest.useRealTimers();
  }
});

it('android: long-press selects rows and the selection bar removes them', async () => {
  await renderActivity('android');
  await waitFor(() => expect(screen.getByTestId('queue-pause-1')).toBeTruthy());
  expect(screen.queryByTestId('swipe-row-1')).toBeNull();
  await fireEvent(screen.getByTestId('queue-open-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('selection-bar')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-open-2'));
  expect(screen.getByTestId('selection-bar-count').props.children).toBe('2 selected');
  await fireEvent.press(screen.getByTestId('selection-remove'));
  await waitFor(() => expect(screen.getByText('Remove 2 downloads?')).toBeTruthy());
});

// MA2-4: selection mode must not let bulk Remove delete a download that is
// waiting for or running its import (the same guard as swipe and single remove).
it('android: an importing row cannot be selected for bulk Remove', async () => {
  server.use(
    http.get('https://srv/api/downloads', () =>
      HttpResponse.json({
        downloads: fixtureDownloads.map((d) =>
          d.id === 2 ? { ...d, status: 'importing', progress: 1, paused: false } : d,
        ),
      }),
    ),
  );
  await renderActivity('android');
  await waitFor(() => expect(screen.getByTestId('queue-pause-1')).toBeTruthy());
  await fireEvent(screen.getByTestId('queue-open-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('selection-bar')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-open-2'));
  expect(screen.getByTestId('selection-bar-count').props.children).toBe('1 selected');
  expect(toasts().at(-1)?.message).toMatch(/importing/i);
  await fireEvent.press(screen.getByTestId('selection-remove'));
  await waitFor(() => expect(screen.getByText('Remove Vinland Saga?')).toBeTruthy());
});

it('android: changing the series filter clears the selection', async () => {
  let setParams: (p: { seriesId?: string }) => void = () => undefined;
  function Routed() {
    const [params, set] = useState<{ seriesId?: string }>({});
    setParams = set;
    return (
      <NavigationRouteContext.Provider value={{ key: 'activity', name: 'Activity', params }}>
        <Activity />
      </NavigationRouteContext.Provider>
    );
  }
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform="android">
            <Routed />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('queue-open-1')).toBeTruthy());
  await fireEvent(screen.getByTestId('queue-open-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('selection-bar')).toBeTruthy());
  await act(async () => setParams({ seriesId: '1' }));
  await waitFor(() => expect(screen.queryByTestId('selection-bar')).toBeNull());
});

it('ios: queue rows sit behind a swipe row', async () => {
  await renderActivity('ios');
  await waitFor(() => expect(screen.getByTestId('swipe-row-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('swipe-row-1-action'));
  await waitFor(() => expect(screen.getByText('Remove Vinland Saga?')).toBeTruthy());
});

it('client down: names the torrent client and retries', async () => {
  let calls = 0;
  server.use(
    http.get('https://srv/api/downloads', async () => {
      calls += 1;
      return HttpResponse.json({
        downloads: fixtureDownloads,
        clients: { torrent: { client: 'rtorrent', state: 'unreachable', error: 'ECONNREFUSED' } },
      });
    }),
  );
  await renderActivity();
  await waitFor(() => expect(screen.getByTestId('activity-client-down')).toBeTruthy());
  expect(screen.getByText("Can't reach rTorrent")).toBeTruthy();
  const before = calls;
  await fireEvent.press(screen.getByTestId('activity-client-retry'));
  await waitFor(() => expect(calls).toBeGreaterThan(before));
});

it('history: clear asks first, then deletes', async () => {
  let cleared = false;
  server.use(
    http.delete('https://srv/api/downloads/history', () => {
      cleared = true;
      return HttpResponse.json({ ok: true, deleted: 2 });
    }),
  );
  await renderActivity();
  await fireEvent.press(screen.getByTestId('tab-history'));
  await waitFor(() => expect(screen.getByTestId('history-row-5')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('activity-more'));
  await waitFor(() => expect(screen.getByText('Clear history')).toBeTruthy());
  await fireEvent.press(screen.getByText('Clear history'));
  await waitFor(() => expect(screen.getByTestId('clear-history-confirm')).toBeTruthy(), {
    timeout: 3000,
  });
  expect(cleared).toBe(false);
  await fireEvent.press(screen.getByTestId('clear-history-confirm'));
  await waitFor(() => expect(cleared).toBe(true));
});

it('empty queue: Discover and Add series', async () => {
  server.use(http.get('https://srv/api/downloads', () => HttpResponse.json({ downloads: [] })));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Activity />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByText('No active downloads')).toBeTruthy());
  await waitFor(() => expect(screen.getByTestId('activity-idle-add')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-history'));
  expect(screen.getByText('No history yet')).toBeTruthy();
});
