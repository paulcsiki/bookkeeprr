import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useConnectivity } from '@/state/connectivityStore';
import { useLinksBannerDismissed } from '@/features/suwayomi/linksBanner';
import { server } from '../../mocks/server';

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
jest.mock('@/api/hooks/useDashboard', () => ({
  useDashboard: () => ({ data: undefined, refetch: jest.fn() }),
}));
jest.mock('@/api/hooks/useDashboardPrefs', () => ({
  useDashboardPrefs: () => ({ data: undefined, refetch: jest.fn() }),
  useSetDashboardPrefs: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => ({ data: undefined, refetch: jest.fn() }),
}));
const mockDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: mockDispatch }),
    }),
    useFocusEffect: (cb: () => void) => cb(),
  };
});

import { AuthProvider } from '@/auth/AuthContext';
import HomeDashboard from '@/screens/HomeDashboard';

const SETTINGS = {
  enabled: true,
  baseUrl: 'http://suwayomi:4567',
  authMode: 'none',
  username: '',
  password: '',
  preferredSources: [],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};
const link = (id: number, status: string) => ({
  id,
  seriesId: id,
  sourceId: '1',
  sourceName: 'MangaDex',
  mangaId: 100 + id,
  mangaTitle: `Match ${id}`,
  chapterCount: 10,
  status,
  score: 0.8,
  brokenReason: null,
  lastCheckedAt: null,
  series: {
    id,
    title: `Series ${id}`,
    contentType: 'manga',
    granularity: 'chapter',
    coverUrl: null,
  },
  needsGranularityChoice: false,
  matchReason: null,
});

function serve(opts: {
  role?: 'admin' | 'user';
  proposed?: number;
  broken?: number;
  settings?: object;
  linksFail?: boolean;
}) {
  const asked: string[] = [];
  server.use(
    http.get('https://srv/api/downloads/counts', () =>
      HttpResponse.json({ active: 0, failed: 0, failedRecent: 0 }),
    ),
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'a@b.co',
        email: null,
        displayName: null,
        role: opts.role ?? 'admin',
      }),
    ),
    http.get('https://srv/api/settings/suwayomi', () => {
      asked.push('settings');
      return HttpResponse.json({ ...SETTINGS, ...opts.settings });
    }),
    http.get('https://srv/api/suwayomi/links', ({ request }) => {
      asked.push('links');
      if (opts.linksFail) return HttpResponse.json({ error: 'boom' }, { status: 500 });
      const status = new URL(request.url).searchParams.get('status');
      const n = status === 'proposed' ? (opts.proposed ?? 0) : (opts.broken ?? 0);
      return HttpResponse.json({
        links: Array.from({ length: n }, (_, i) =>
          link(i + (status === 'broken' ? 50 : 1), status!),
        ),
      });
    }),
  );
  return asked;
}

async function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    await render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <AuthProvider>
            <HomeDashboard />
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  mockDispatch.mockClear();
  useLinksBannerDismissed.setState({ dismissed: false });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('admins with pending links see the banner; Review opens the links page; dismiss hides it', async () => {
  serve({ proposed: 2, broken: 1 });
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('home-suwayomi-links')).toBeTruthy(), {
    timeout: 4000,
  });
  expect(screen.getByTestId('home-suwayomi-links')).toHaveTextContent(
    /3 Suwayomi links need review/,
  );
  await fireEvent.press(screen.getByTestId('home-suwayomi-links-action'));
  expect(JSON.stringify(mockDispatch.mock.calls[0][0])).toContain('"SuwayomiLinks"');
  await fireEvent.press(screen.getByTestId('home-suwayomi-links-dismiss'));
  expect(screen.queryByTestId('home-suwayomi-links')).toBeNull();
  // Dismissed for the session: a remount stays quiet.
  await screen.unmount();
  await renderHome();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByTestId('home-suwayomi-links')).toBeNull();
});

it('hidden at zero, on an error, when Suwayomi is off, and for members', async () => {
  serve({ proposed: 0, broken: 0 });
  await renderHome();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByTestId('home-suwayomi-links')).toBeNull();
  await screen.unmount();

  serve({ linksFail: true });
  await renderHome();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByTestId('home-suwayomi-links')).toBeNull();
  await screen.unmount();

  const off = serve({ proposed: 3, settings: { enabled: false } });
  await renderHome();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByTestId('home-suwayomi-links')).toBeNull();
  expect(off).not.toContain('links');
  await screen.unmount();

  const member = serve({ role: 'user', proposed: 3 });
  await renderHome();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByTestId('home-suwayomi-links')).toBeNull();
  expect(member).toEqual([]);
});
