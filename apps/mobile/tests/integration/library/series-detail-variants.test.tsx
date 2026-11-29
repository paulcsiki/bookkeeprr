/**
 * Series detail redesign: the variants of the approved design (manga with
 * gaps, complete manga, chapter-based, audiobook), admin vs member gating, the
 * Search releases sheet (stored releases first, live search only on demand),
 * settings save and delete.
 */
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { fixtureDetail } from '../../mocks/fixtures';
import { server } from '../../mocks/server';

const BASE = 'https://srv';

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

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteSeriesId = '1';
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useRoute: () => ({ params: { seriesId: mockRouteSeriesId } }),
  };
});

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <SeriesOverview />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

function asMember() {
  server.use(
    http.get(`${BASE}/api/mobile/me`, () =>
      HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'user' }),
    ),
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
  mockRouteSeriesId = '1';
});

it('manga with gaps: Find missing, Volumes tab, on-disk chip, admin Settings', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy());
  // Vinland Saga: 22 of 25 volumes on disk.
  expect(screen.getByTestId('btn-interactive-search')).toHaveTextContent('Find missing (3)');
  expect(screen.getByTestId('series-ondisk-chip')).toHaveTextContent('22 of 25 volumes on disk');
  expect(screen.getByTestId('btn-volumes')).toHaveTextContent('Volumes 25');
  expect(screen.getByTestId('btn-primary-action')).toHaveTextContent(/Read/);

  await fireEvent.press(screen.getByTestId('btn-volumes'));
  await waitFor(() => expect(screen.getByTestId('screen-series-volumes')).toBeTruthy());
  expect(screen.getByTestId('volumes-filter-missing')).toHaveTextContent('Not on disk 3');
  // A missing volume is a dashed "Not on disk" tile, never a cover.
  expect(screen.getByTestId('vol-missing-23')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('volumes-filter-disk'));
  expect(screen.queryByTestId('vol-23')).toBeNull();
});

it('complete manga: no Find missing, offers Download all', async () => {
  mockRouteSeriesId = '2'; // Berserk 41/41
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-download-phone')).toBeTruthy());
  expect(screen.queryByTestId('btn-interactive-search')).toBeNull();
  expect(screen.getByTestId('btn-download-phone')).toHaveTextContent('Download all');
});

it('comics call their units Issues', async () => {
  mockRouteSeriesId = '4'; // Saga (comic)
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-volumes')).toBeTruthy());
  expect(screen.getByTestId('btn-volumes')).toHaveTextContent('Issues 11');
});

it('audiobook: single item, Listen, no Volumes tab', async () => {
  mockRouteSeriesId = '6';
  server.use(
    http.get(`${BASE}/api/series/6`, () =>
      HttpResponse.json({ ...fixtureDetail(6), runtimeMinutes: 970 }),
    ),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-primary-action')).toBeTruthy());
  expect(screen.getByTestId('btn-primary-action')).toHaveTextContent(/Listen/);
  // The runtime, not "Audiobook" again next to the AUDIOBOOK pill.
  expect(screen.getByTestId('series-kind')).toHaveTextContent('16 h 10 min');
  // A fact in normal case, not shouted like the "19 VOLUMES" kind label.
  expect(screen.getByTestId('series-kind')).not.toHaveStyle({ textTransform: 'uppercase' });
  // Said once: the Listen button doesn't repeat the runtime.
  expect(screen.getByTestId('btn-primary-action')).not.toHaveTextContent(/16 h 10 min/);
  expect(screen.queryByTestId('btn-volumes')).toBeNull();
  expect(screen.getByTestId('btn-download-phone')).toHaveTextContent('Download');
});

it('single item with no known runtime hides the kind line', async () => {
  mockRouteSeriesId = '6';
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-primary-action')).toBeTruthy());
  expect(screen.queryByTestId('series-kind')).toBeNull();
});

it('chapter-based: Chapters tab groups by volume and toggles read', async () => {
  mockRouteSeriesId = '7';
  let readBody: unknown = null;
  server.use(
    http.get(`${BASE}/api/series/7`, () =>
      HttpResponse.json({ ...fixtureDetail(7), granularity: 'chapter', totalChapters: 3 }),
    ),
    http.get(`${BASE}/api/series/7/chapters`, () =>
      HttpResponse.json({
        chapters: [1, 2, 3].map((n) => ({
          id: n,
          number: String(n),
          numberSort: n,
          title: `Chapter ${n}`,
          released: '2024-01-0' + n,
          volumeNumber: n < 3 ? 1 : null,
          present: n < 3,
          downloading: false,
          loose: false,
          read: n === 1,
          fileId: n < 3 ? 500 + n : null,
        })),
      }),
    ),
    http.post(`${BASE}/api/series/7/chapters/:cid/read`, async ({ request, params }) => {
      readBody = { cid: params.cid, body: await request.json() };
      return HttpResponse.json({ ok: true });
    }),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-chapters')).toBeTruthy());
  expect(screen.queryByTestId('btn-volumes')).toBeNull();
  expect(screen.getByTestId('series-kind')).toHaveTextContent('3 chapters');
  expect(screen.getByTestId('btn-interactive-search')).toHaveTextContent('Find missing (1)');

  await fireEvent.press(screen.getByTestId('btn-chapters'));
  await waitFor(() => expect(screen.getByTestId('chapter-group-v1')).toBeTruthy());
  expect(screen.getByTestId('chapter-group-none')).toBeTruthy();
  expect(screen.getByTestId('chapters-summary')).toHaveTextContent(
    '3 synced of 3 known · 2 on disk · 1 read',
  );
  await fireEvent.press(screen.getByTestId('chapter-read-2'));
  expect(mockNavigate).toHaveBeenCalledWith('Reader', {
    fileId: '502',
    unit: 'chapter',
    coverUrl: null,
    title: 'Chainsaw Man',
    contentType: 'manga',
  });

  await fireEvent.press(screen.getByTestId('chapter-toggle-2'));
  await waitFor(() => expect(readBody).toEqual({ cid: '2', body: { read: true } }));
  // Not on disk (admin) opens Search releases for that chapter.
  await fireEvent.press(screen.getByTestId('chapter-find-3'));
  await waitFor(() => expect(screen.getByTestId('releases-sheet')).toBeTruthy());
  expect(screen.getByText(/Looking for Ch\. 3/)).toBeTruthy();
});

it('member: no Settings tab, but can search and grab releases', async () => {
  asMember();
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-primary-action')).toBeTruthy());
  // Give useMe a beat to resolve as a member.
  await waitFor(() => expect(screen.queryByTestId('btn-settings-tab')).toBeNull());
  // Members may run an interactive search and grab what it offers (the
  // server allows it); only adding a download manually stays admin-only.
  expect(screen.getByTestId('btn-interactive-search')).toHaveTextContent('Find missing (3)');
  await fireEvent.press(screen.getByTestId('btn-volumes'));
  await waitFor(() => expect(screen.getByTestId('vol-23')).toBeTruthy());
  expect(screen.getByTestId('btn-find-all-missing')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('vol-23'));
  await waitFor(() => expect(screen.getByTestId('releases-sheet')).toBeTruthy());
});

it('Search releases opens on stored releases and only asks indexers on demand', async () => {
  let liveCalls = 0;
  let grabbed: string | null = null;
  server.use(
    http.get(`${BASE}/api/series/1/releases`, () =>
      HttpResponse.json({
        releases: [
          {
            id: 9,
            title: 'Vinland Saga v23',
            targetKind: 'volume',
            targetLow: 23,
            targetHigh: 23,
            sizeBytes: 300_000_000,
            seeders: 12,
            publishedAt: '2026-05-25T20:00:00Z',
            score: 92,
            rejectionReason: null,
            ownership: 'none',
            indexerName: 'Nyaa',
            indexerKind: 'torznab',
            suwayomiStale: false,
          },
        ],
      }),
    ),
    http.post(`${BASE}/api/search/interactive`, () => {
      liveCalls += 1;
      return HttpResponse.json({
        results: [
          {
            item: {
              guid: 'raw',
              title: 'Vinland Saga v24 RAW',
              link: 'magnet:?xt=urn:btih:abc',
              seeders: 3,
              leechers: 0,
              sizeBytes: 100,
              publishedAt: '2026-05-25T20:00:00Z',
              indexerId: 2,
              indexerName: 'AB',
            },
            parsed: { targetKind: 'volume', targetLow: 24, targetHigh: 24 },
            matchResult: { matches: false, reason: 'language' },
            ownership: 'none',
            releaseId: null,
          },
        ],
        errors: [],
      });
    }),
    http.post(`${BASE}/api/releases/:id/grab`, ({ params }) => {
      grabbed = String(params.id);
      return HttpResponse.json({ downloadId: 1, qbtHash: 'h', status: 'queued' }, { status: 201 });
    }),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-interactive-search'));
  await waitFor(() => expect(screen.getByTestId('release-9')).toBeTruthy());
  expect(liveCalls).toBe(0);
  expect(within(screen.getByTestId('release-9')).getByText('Vol. 23')).toBeTruthy();

  await fireEvent.press(screen.getByTestId('btn-grab-9'));
  await waitFor(() => expect(grabbed).toBe('9'));

  await fireEvent.press(screen.getByTestId('btn-search-indexers'));
  await waitFor(() => expect(liveCalls).toBe(1));
  // The non-match is hidden behind "Matches only"; turning it off shows the
  // reason and Force grab (with a confirm step).
  await waitFor(() => expect(screen.getByText(/1 hidden/)).toBeTruthy());
  await fireEvent.press(screen.getByTestId('releases-matches-only'));
  await waitFor(() => expect(screen.getByTestId('release-live:2:raw')).toBeTruthy());
  expect(screen.getByText(/Not a match: Language not allowed/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-force-grab-live:2:raw'));
  expect(screen.getByText('Sure? Grab')).toBeTruthy();
});

it('Settings saves only the edited fields', async () => {
  let patch: unknown = null;
  server.use(
    http.get(`${BASE}/api/series/1`, () =>
      HttpResponse.json({
        ...fixtureDetail(1),
        monitoring: 'all',
        rootPath: '/media/manga/Vinland Saga',
        granularity: 'volume',
        qualityProfileId: 1,
        extraSearchTermsJson: '[]',
      }),
    ),
    http.get(`${BASE}/api/quality-profiles`, () =>
      HttpResponse.json([
        { id: 1, name: 'Default', isDefault: true },
        { id: 2, name: 'Digital only' },
      ]),
    ),
    http.patch(`${BASE}/api/series/1`, async ({ request }) => {
      patch = await request.json();
      return HttpResponse.json({ ok: true });
    }),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-settings-tab'));
  await waitFor(() => expect(screen.getByTestId('monitor-missing')).toBeTruthy());
  expect(screen.queryByTestId('save-bar')).toBeNull();
  await fireEvent.press(screen.getByTestId('monitor-missing'));
  await waitFor(() => expect(screen.getByTestId('save-bar')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(patch).toEqual({ monitoring: 'missing' }));
});

it('an ebook offers only All and None monitoring', async () => {
  server.use(
    http.get(`${BASE}/api/series/1`, () =>
      HttpResponse.json({
        ...fixtureDetail(1),
        contentType: 'ebook',
        monitoring: 'all',
        rootPath: '/media/ebooks/Dune',
        granularity: 'volume',
        qualityProfileId: 1,
        extraSearchTermsJson: '[]',
      }),
    ),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-settings-tab'));
  await waitFor(() => expect(screen.getByTestId('monitor-all')).toBeTruthy());
  expect(screen.getByTestId('monitor-none')).toBeTruthy();
  expect(screen.queryByTestId('monitor-future')).toBeNull();
  expect(screen.queryByTestId('monitor-missing')).toBeNull();
});

it('Delete needs the title typed, then deletes (optionally with files) and leaves', async () => {
  let url: string | null = null;
  server.use(
    http.delete(`${BASE}/api/series/1`, ({ request }) => {
      url = request.url;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-settings-tab'));
  await waitFor(() => expect(screen.getByTestId('btn-delete-series')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-delete-series'));
  await waitFor(() => expect(screen.getByTestId('delete-confirm')).toBeTruthy());
  expect(screen.getByTestId('delete-confirm')).toBeDisabled();
  await fireEvent.changeText(screen.getByTestId('delete-confirm-input'), 'Vinland Saga');
  await fireEvent.press(screen.getByTestId('delete-files-toggle'));
  expect(screen.getByTestId('delete-confirm')).toHaveTextContent('Delete series and files');
  await fireEvent.press(screen.getByTestId('delete-confirm'));
  await waitFor(() => expect(url).toContain('deleteFiles=true'));
  await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
});
