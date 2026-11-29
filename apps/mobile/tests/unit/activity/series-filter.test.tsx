import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationRouteContext } from '@react-navigation/native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import Activity from '@/screens/Activity';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { downloadsKey } from '@/api/hooks/useDownloads';
import { KitPlatformProvider } from '@/components/kit';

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

const mockSetParams = jest.fn();
const mockListeners: Record<string, () => void> = {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    canGoBack: () => true,
    getParent: () => undefined,
    setParams: mockSetParams,
    addListener: (name: string, cb: () => void) => {
      mockListeners[name] = cb;
      return () => undefined;
    },
  }),
}));

const NOW = new Date().toISOString();
const row = (id: number, status: string, extra: Record<string, unknown> = {}) => ({
  id,
  qbtHash: `h${id}`,
  status,
  addedAt: NOW,
  title: `Release ${id}`,
  progress: 0.4,
  completedAt: null,
  importedAt: null,
  error: null,
  release: null,
  series: { id: 7, title: 'Vinland Saga', contentType: 'manga' },
  ...extra,
});

const urls: string[] = [];
function serve(rows: unknown[]) {
  server.use(
    http.get('https://srv/api/downloads', ({ request }) => {
      urls.push(request.url);
      return HttpResponse.json({ downloads: rows });
    }),
  );
}

async function renderActivity(params?: { seriesId?: string; seriesTitle?: string }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <NavigationRouteContext.Provider
            value={{ key: 'a', name: 'Activity', ...(params ? { params } : {}) }}
          >
            <KitPlatformProvider platform="android">
              <Activity />
            </KitPlatformProvider>
          </NavigationRouteContext.Provider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  urls.length = 0;
  mockSetParams.mockClear();
});

it('downloadsKey keeps the unfiltered and filtered lists apart', () => {
  expect(downloadsKey()).toEqual(['downloads', { seriesId: undefined }]);
  expect(downloadsKey('7')).toEqual(['downloads', { seriesId: '7' }]);
});

it('without the param it fetches the unfiltered list and shows no chip', async () => {
  serve([row(1, 'downloading')]);
  await renderActivity();
  await waitFor(() => expect(urls.length).toBeGreaterThan(0));
  expect(urls[0]).not.toContain('seriesId');
  expect(screen.queryByTestId('activity-series-chip')).toBeNull();
});

it('with seriesId it fetches ?seriesId=, shows the chip and counts only those rows', async () => {
  serve([row(1, 'downloading'), row(2, 'downloading')]);
  await renderActivity({ seriesId: '7' });
  await waitFor(() => expect(urls[0]).toContain('seriesId=7'));
  expect(await screen.findByText('Vinland Saga ×')).toBeTruthy();
  expect(await screen.findByText(/^2 downloading/)).toBeTruthy();
});

it('clearing the chip drops the param', async () => {
  serve([row(1, 'downloading')]);
  await renderActivity({ seriesId: '7' });
  await fireEvent.press(await screen.findByTestId('activity-series-chip'));
  expect(mockSetParams).toHaveBeenCalledWith({ seriesId: undefined, seriesTitle: undefined });
});

it('clears the param on blur so the Home button opens the full list', async () => {
  serve([]);
  await renderActivity({ seriesId: '7' });
  await waitFor(() => expect(mockListeners.blur).toBeDefined());
  mockListeners.blur!();
  expect(mockSetParams).toHaveBeenCalledWith({ seriesId: undefined, seriesTitle: undefined });
});

it('lists imported rows under History with a solid Imported badge', async () => {
  serve([row(3, 'imported', { importedAt: NOW })]);
  await renderActivity({ seriesId: '7' });
  await fireEvent.press(await screen.findByTestId('tab-history'));
  expect(await screen.findByText('Imported')).toBeTruthy();
});

describe('bulk actions while filtered to one series', () => {
  const posts: string[] = [];
  const deletes: string[] = [];
  beforeEach(() => {
    posts.length = 0;
    deletes.length = 0;
    server.use(
      http.post('https://srv/api/downloads/*', ({ request }) => {
        posts.push(new URL(request.url).pathname);
        return HttpResponse.json({ ok: true, queued: true, retried: 1, searches: 1 });
      }),
      http.delete('https://srv/api/downloads/*', ({ request }) => {
        deletes.push(new URL(request.url).pathname);
        return HttpResponse.json({ ok: true, deleted: 1 });
      }),
    );
  });

  it('Pause all pauses only the visible rows', async () => {
    serve([row(1, 'downloading'), row(2, 'downloading')]);
    await renderActivity({ seriesId: '7', seriesTitle: 'Vinland Saga' });
    await fireEvent.press(await screen.findByTestId('activity-more'));
    await fireEvent.press(await screen.findByText('Pause all'));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.sort()).toEqual(['/api/downloads/h1/pause', '/api/downloads/h2/pause']);
    expect(posts).not.toContain('/api/downloads/pause-all');
  });

  it('hides Clear history (the server clears every series)', async () => {
    serve([row(3, 'imported', { importedAt: NOW })]);
    await renderActivity({ seriesId: '7', seriesTitle: 'Vinland Saga' });
    await fireEvent.press(await screen.findByTestId('tab-history'));
    expect(await screen.findByText('Imported')).toBeTruthy();
    expect(screen.queryByTestId('activity-more')).toBeNull();
    expect(screen.queryByText('Clear history')).toBeNull();
  });

  it('Search again for all retries only the visible blocked rows', async () => {
    serve([
      row(1, 'failed', { error: 'stalled' }),
      row(2, 'failed', { error: 'stalled' }),
    ]);
    await renderActivity({ seriesId: '7', seriesTitle: 'Vinland Saga' });
    await fireEvent.press(await screen.findByTestId('tab-blocked'));
    await fireEvent.press(await screen.findByTestId('btn-retry-all-failed'));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.sort()).toEqual(['/api/downloads/h1/retry', '/api/downloads/h2/retry']);
  });

  it('a failure group retry also stays within the series', async () => {
    serve([row(1, 'failed', { error: 'stalled' })]);
    await renderActivity({ seriesId: '7', seriesTitle: 'Vinland Saga' });
    await fireEvent.press(await screen.findByTestId('tab-blocked'));
    const retry = await screen.findByTestId(/^failure-group-retry-/);
    await fireEvent.press(retry);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts).toEqual(['/api/downloads/h1/retry']);
  });
});

it('filtered empty queue says nothing was grabbed for this series', async () => {
  serve([]);
  await renderActivity({ seriesId: '7', seriesTitle: 'Vinland Saga' });
  expect(await screen.findByText('No downloads for this series')).toBeTruthy();
  expect(screen.getByText('Nothing has been grabbed for this series yet.')).toBeTruthy();
  expect(screen.queryByTestId('activity-idle-discover')).toBeNull();
});

it('labels the series chip for screen readers', async () => {
  serve([row(1, 'downloading')]);
  await renderActivity({ seriesId: '7', seriesTitle: 'Vinland Saga' });
  const chip = await screen.findByTestId('activity-series-chip');
  expect(chip.props.accessibilityLabel).toBe('Vinland Saga, clear series filter');
});
