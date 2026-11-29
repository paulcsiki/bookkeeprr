/**
 * The CollectionMatch screen against MSW handlers shaped like the real routes:
 * convert (candidate and manual name), add titles (members POST per title with
 * move warnings), match, the tablet two-pane layout, the 403 toast and the
 * member lock-out.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CollectionMatch from '@/screens/library/CollectionMatch';
import { TabBarInsetProvider } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useToasts } from '@/state/toastStore';
import { useShellTabBarStore } from '@/state/shellTabBarStore';
import type { CollectionMatchParams } from '@/navigation/types';
import { server } from '../../mocks/server';

const BASE = 'https://srv';

const mockWin = { width: 390, height: 844 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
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
const mockNav = { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn() };
let mockParams: CollectionMatchParams = { mode: 'convert', contentType: 'ebook' };
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => mockNav,
    useRoute: () => ({ params: mockParams }),
  };
});

const row = (id: number, title: string, contentType = 'ebook') => ({
  id,
  title,
  contentType,
  coverUrl: null,
  monitored: true,
  volumes: 1,
  downloaded: 1,
});
const library = [
  row(1, 'Mistborn'),
  row(2, 'The Well of Ascension'),
  row(3, 'Elantris'),
  row(4, 'Some Manga', 'manga'),
];
// Title 3 is already in collection 2 ("Cosmere").
const collections = [
  {
    id: 1,
    name: 'Mistborn Era 1',
    contentType: 'ebook',
    coverUrl: null,
    totalBooks: 3,
    memberCount: 0,
    source: 'manual',
  },
  {
    id: 2,
    name: 'Cosmere',
    contentType: 'ebook',
    coverUrl: null,
    totalBooks: null,
    memberCount: 1,
    source: 'manual',
  },
];
const detailOf = (id: number) => ({
  ...collections.find((c) => c.id === id)!,
  description: null,
  books:
    id === 2
      ? [
          {
            position: null,
            title: 'Elantris',
            externalRef: null,
            coverUrl: null,
            owned: true,
            seriesId: 3,
          },
        ]
      : [
          {
            position: 1,
            title: 'Mistborn',
            externalRef: null,
            coverUrl: null,
            owned: false,
            seriesId: null,
          },
        ],
});
const candidate = {
  source: 'openlibrary',
  contentType: 'ebook',
  externalId: 'OL1W',
  name: 'Mistborn Saga',
  coverUrl: null,
  description: 'Allomancy.',
  totalBooks: 12,
  entries: [
    { position: 1, title: 'Mistborn', externalRef: null, coverUrl: null },
    { position: 2, title: 'The Well of Ascension', externalRef: null, coverUrl: null },
  ],
  matchedSeriesIds: [1, 2],
};

let calls: { method: string; url: string; body: unknown }[] = [];
let candidateList: unknown[] = [candidate];

beforeEach(() => {
  mockWin.width = 390;
  mockWin.height = 844;
  Object.values(mockNav).forEach((f) => f.mockClear());
  (tokenStore.clear as jest.Mock).mockClear();
  useToasts.setState({ toasts: [] });
  calls = [];
  candidateList = [candidate];
  const record = async (method: string, request: Request) => {
    const url = new URL(request.url).pathname;
    calls.push({ method, url, body: await request.json() });
  };
  server.use(
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows: library, total: library.length, page: 1, limit: 50 }),
    ),
    http.get(`${BASE}/api/book-series`, () => HttpResponse.json({ bookSeries: collections })),
    http.get(`${BASE}/api/book-series/:id`, ({ params }) =>
      HttpResponse.json(detailOf(Number(params.id))),
    ),
    http.post(`${BASE}/api/book-series/match-candidates`, async ({ request }) => {
      await record('POST', request);
      return HttpResponse.json({ candidates: candidateList });
    }),
    http.post(`${BASE}/api/book-series/convert`, async ({ request }) => {
      await record('POST', request);
      return HttpResponse.json({ bookSeriesId: 9, merged: false, moved: [] });
    }),
    http.post(`${BASE}/api/book-series/:id/match`, async ({ request, params }) => {
      await record('POST', request);
      return HttpResponse.json({ ...detailOf(Number(params.id)), name: 'Mistborn Saga' });
    }),
    http.post(`${BASE}/api/book-series/:id/members`, async ({ request, params }) => {
      const body = (await request.json()) as { seriesId: number };
      calls.push({ method: 'POST', url: new URL(request.url).pathname, body });
      return HttpResponse.json({
        ...detailOf(Number(params.id)),
        moved: body.seriesId === 3 ? [{ fromBookSeriesId: 2 }] : [],
      });
    }),
  );
});

async function wrap(p: CollectionMatchParams, mini = 0) {
  mockParams = p;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <TabBarInsetProvider value={mini > 0 ? { overlay: mini } : null}>
            <CollectionMatch />
          </TabBarInsetProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const lastToast = () => useToasts.getState().toasts.at(-1)?.message;
const posted = (path: string) => calls.filter((c) => c.url === path).map((c) => c.body);

describe('convert', () => {
  it('hides the phone tab bar while open, so its footer is not covered', async () => {
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1] });
    await screen.findByTestId('collection-title-1');
    expect(useShellTabBarStore.getState().hidden).toBe(true);
    await screen.unmount();
    expect(useShellTabBarStore.getState().hidden).toBe(false);
  });

  it('the titles list ends clear of the audiobook mini player', async () => {
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1] }, 98);
    await screen.findByTestId('collection-title-1');
    expect(
      StyleSheet.flatten(screen.getByTestId('collection-titles').props.contentContainerStyle)
        .paddingBottom,
    ).toBe(98 + 16);
  });

  it('waits for the memberships before listing titles, and drops pre-ticks already in a collection', async () => {
    server.use(
      http.get(`${BASE}/api/book-series`, async () => {
        await new Promise((r) => setTimeout(r, 300));
        return HttpResponse.json({ bookSeries: collections });
      }),
    );
    // 3 (Elantris) is in Cosmere: pre-ticked from a stale library, it must not be sent.
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1, 3] });
    expect(await screen.findByTestId('collection-titles-loading')).toBeTruthy();
    expect(screen.queryByTestId('collection-title-3')).toBeNull();
    await screen.findByTestId('collection-title-1', {}, { timeout: 3000 });
    expect(screen.queryByTestId('collection-title-3')).toBeNull();
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await screen.findByTestId('collection-match-candidate-0');
    expect(posted('/api/book-series/match-candidates')).toEqual([
      { contentType: 'ebook', seriesIds: [1] },
    ]);
  });

  it('pre-ticks the title, matches the top candidate and converts', async () => {
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1] });
    // Titles step: standalone ebooks only (Elantris is in Cosmere, the manga is out).
    await screen.findByTestId('collection-title-1');
    await waitFor(() => expect(screen.queryByTestId('collection-title-3')).toBeNull());
    expect(screen.queryByTestId('collection-title-4')).toBeNull();
    await fireEvent.press(screen.getByTestId('collection-title-2'));
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    // Match step.
    const c0 = await screen.findByTestId('collection-match-candidate-0');
    expect(within(c0).getByText('Open Library')).toBeTruthy();
    expect(screen.getByTestId('collection-match-candidate-0-facts')).toHaveTextContent(
      '12 books · matches 2 of 2',
    );
    expect(posted('/api/book-series/match-candidates')).toEqual([
      { contentType: 'ebook', seriesIds: [1, 2] },
    ]);
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    // Confirm step: positions resolved from the saga's catalogue.
    const preview = await screen.findByTestId('collection-match-preview');
    expect(within(preview).getAllByText('Mistborn Saga').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('collection-preview-2')).getByText('#2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('collection-match-confirm'));
    await waitFor(() =>
      expect(mockNav.replace).toHaveBeenCalledWith('BookSeriesDetail', { bookSeriesId: '9' }),
    );
    expect(posted('/api/book-series/convert')).toEqual([{ seriesIds: [1, 2], candidate }]);
    expect(lastToast()).toBe('Collection created');
  });

  it('caps convert at 50 titles: a larger pre-tick keeps the first 50 and the rest cannot be ticked', async () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      row(100 + i, `Book ${String(i).padStart(2, '0')}`),
    );
    server.use(
      http.get(`${BASE}/api/series`, () =>
        HttpResponse.json({ rows: many, total: many.length, page: 1, limit: 100 }),
      ),
    );
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: many.map((r) => r.id) });
    await screen.findByTestId('collection-title-100');
    await waitFor(() =>
      expect(screen.getByTestId('collection-titles-limit')).toHaveTextContent(
        /50 of the 60 you picked are ticked/,
      ),
    );
    expect(screen.getByTestId('collection-titles-limit')).toHaveTextContent(/50\/50/);
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await screen.findByTestId('collection-match-candidate-0');
    const sent = posted('/api/book-series/match-candidates')[0] as { seriesIds: number[] };
    expect(sent.seriesIds).toHaveLength(50);
    expect(sent.seriesIds).toEqual(many.slice(0, 50).map((r) => r.id));
  });

  it('drops titles already in a collection before capping the pre-tick', async () => {
    // Elantris (3) is in Cosmere: picked first, it must not use up one of the 50.
    const many = Array.from({ length: 51 }, (_, i) =>
      row(100 + i, `Book ${String(i).padStart(2, '0')}`),
    );
    const rows = [row(3, 'Elantris'), ...many];
    server.use(
      http.get(`${BASE}/api/series`, () =>
        HttpResponse.json({ rows, total: rows.length, page: 1, limit: 100 }),
      ),
    );
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: rows.map((r) => r.id) });
    await screen.findByTestId('collection-title-100');
    await waitFor(() =>
      expect(screen.getByTestId('collection-titles-limit')).toHaveTextContent(
        /50 of the 51 you picked are ticked/,
      ),
    );
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await screen.findByTestId('collection-match-candidate-0');
    const sent = posted('/api/book-series/match-candidates')[0] as { seriesIds: number[] };
    expect(sent.seriesIds).toEqual(many.slice(0, 50).map((r) => r.id));
  });

  it('at the cap an unticked title is disabled; unticking one frees a slot', async () => {
    const many = Array.from({ length: 51 }, (_, i) =>
      row(100 + i, `Book ${String(i).padStart(2, '0')}`),
    );
    server.use(
      http.get(`${BASE}/api/series`, () =>
        HttpResponse.json({ rows: many, total: many.length, page: 1, limit: 100 }),
      ),
    );
    await wrap({
      mode: 'convert',
      contentType: 'ebook',
      seriesIds: many.slice(1).map((r) => r.id),
    });
    const free = await screen.findByTestId('collection-title-100');
    expect(free.props.accessibilityState).toEqual({ checked: false, disabled: true });
    await fireEvent.press(screen.getByTestId('collection-title-101'));
    await waitFor(() =>
      expect(screen.getByTestId('collection-title-100').props.accessibilityState).toEqual({
        checked: false,
        disabled: false,
      }),
    );
  });

  it('renders a large library lazily, not every title at once', async () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      row(1000 + i, `Title ${String(i).padStart(3, '0')}`),
    );
    server.use(
      http.get(`${BASE}/api/series`, () =>
        HttpResponse.json({ rows: many, total: many.length, page: 1, limit: 500 }),
      ),
    );
    await wrap({ mode: 'convert', contentType: 'ebook' });
    await screen.findByTestId('collection-title-1000');
    expect(screen.queryAllByTestId(/^collection-title-\d+$/).length).toBeLessThan(400);
  });

  it('no candidates: creates without matching under a manual name', async () => {
    candidateList = [];
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1] });
    await screen.findByTestId('collection-title-1');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await screen.findByTestId('collection-match-none');
    await fireEvent.press(screen.getByTestId('collection-match-manual'));
    const name = await screen.findByTestId('collection-match-manual-name');
    await fireEvent.changeText(name, 'My Saga');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await fireEvent.press(await screen.findByTestId('collection-match-confirm'));
    await waitFor(() => expect(mockNav.replace).toHaveBeenCalled());
    expect(posted('/api/book-series/convert')).toEqual([{ seriesIds: [1], manualName: 'My Saga' }]);
  });

  it('a 403 toasts the admin line and keeps the session', async () => {
    server.use(
      http.post(`${BASE}/api/book-series/convert`, () =>
        HttpResponse.json({ message: 'Forbidden' }, { status: 403 }),
      ),
    );
    await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1] });
    await screen.findByTestId('collection-title-1');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await screen.findByTestId('collection-match-candidate-0');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await fireEvent.press(await screen.findByTestId('collection-match-confirm'));
    await waitFor(() => expect(lastToast()).toBe('Only admins can change collections'));
    expect(tokenStore.clear).not.toHaveBeenCalled();
    expect(mockNav.replace).not.toHaveBeenCalled();
  });
});

describe('add titles', () => {
  it('posts members per title and warns about the one that moves', async () => {
    await wrap({ mode: 'add', contentType: 'ebook', bookSeriesId: 1 });
    await fireEvent.press(await screen.findByTestId('collection-title-1'));
    // Elantris is in Cosmere: listed, and the preview warns it moves.
    await fireEvent.press(await screen.findByTestId('collection-title-3'));
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    expect(await screen.findByTestId('collection-preview-3-moves')).toHaveTextContent(
      'Moves out of Cosmere',
    );
    await fireEvent.press(screen.getByTestId('collection-match-confirm'));
    await waitFor(() => expect(mockNav.goBack).toHaveBeenCalled());
    expect(posted('/api/book-series/1/members')).toEqual([
      { seriesId: 1, position: 1 },
      { seriesId: 3 },
    ]);
    // Not convert with targetBookSeriesId: that merge sets no positions, so
    // the catalogue position shown in the preview (#1) would be lost.
    expect(posted('/api/book-series/convert')).toEqual([]);
    expect(lastToast()).toBe('Added 2 books');
  });
});

describe('match', () => {
  it('keeps the chosen saga by identity when a search reorders the list', async () => {
    const other = { ...candidate, externalId: 'OL2W', name: 'Other Saga' };
    const third = { ...candidate, externalId: 'OL3W', name: 'Third Saga' };
    server.use(
      http.post(`${BASE}/api/book-series/match-candidates`, async ({ request }) => {
        const body = (await request.json()) as { query?: string };
        calls.push({ method: 'POST', url: '/api/book-series/match-candidates', body });
        return HttpResponse.json({
          candidates: body.query ? [other, third] : [candidate, other],
        });
      }),
    );
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    await fireEvent.press(await screen.findByTestId('collection-match-candidate-1'));
    await fireEvent.changeText(screen.getByTestId('collection-match-search'), 'saga');
    await fireEvent(screen.getByTestId('collection-match-search'), 'submitEditing');
    await waitFor(() =>
      expect(posted('/api/book-series/match-candidates')).toContainEqual({
        contentType: 'ebook',
        query: 'saga',
      }),
    );
    // 'Other Saga' is now first; an index would have picked 'Third Saga'.
    await screen.findByText('Third Saga');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await fireEvent.press(await screen.findByTestId('collection-match-confirm'));
    await waitFor(() => expect(mockNav.goBack).toHaveBeenCalled());
    expect(posted('/api/book-series/2/match')).toEqual([{ candidate: other }]);
  });

  it('a search every provider failed says so; an empty answer keeps the nothing-found copy', async () => {
    server.use(
      http.post(`${BASE}/api/book-series/match-candidates`, async ({ request }) => {
        const body = (await request.json()) as { query?: string };
        if (body.query === 'down') {
          return HttpResponse.json(
            { error: 'unreachable', code: 'providers-unavailable' },
            { status: 422 },
          );
        }
        return HttpResponse.json({ candidates: body.query ? [] : [candidate] });
      }),
    );
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    await screen.findByTestId('collection-match-candidate-0');
    await fireEvent.changeText(screen.getByTestId('collection-match-search'), 'down');
    await fireEvent(screen.getByTestId('collection-match-search'), 'submitEditing');
    expect(await screen.findByTestId('collection-match-none')).toHaveTextContent(
      'Providers are unavailable, try again later.',
    );
    await fireEvent.changeText(screen.getByTestId('collection-match-search'), 'nothing');
    await fireEvent(screen.getByTestId('collection-match-search'), 'submitEditing');
    await waitFor(() =>
      expect(screen.getByTestId('collection-match-none')).toHaveTextContent(
        'No sagas found. Try searching by name.',
      ),
    );
  });

  it('a 403 on candidates is a permission line and keeps the session', async () => {
    server.use(
      http.post(`${BASE}/api/book-series/match-candidates`, () =>
        HttpResponse.json({ message: 'Forbidden', code: 'forbidden' }, { status: 403 }),
      ),
    );
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    expect(await screen.findByTestId('collection-match-none')).toHaveTextContent(
      'Only admins can match collections.',
    );
    expect(tokenStore.clear).not.toHaveBeenCalled();
  });

  it('matches the collection to the chosen saga', async () => {
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    await screen.findByTestId('collection-match-candidate-0');
    expect(posted('/api/book-series/match-candidates')).toEqual([
      { contentType: 'ebook', seriesIds: [3] },
    ]);
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    expect(await screen.findByTestId('collection-match-old')).toHaveTextContent(
      'Was Cosmere · Manual',
    );
    await fireEvent.press(screen.getByTestId('collection-match-confirm'));
    await waitFor(() => expect(mockNav.goBack).toHaveBeenCalled());
    expect(posted('/api/book-series/2/match')).toEqual([{ candidate }]);
  });

  it('a 409 identity clash offers to open the collection that already has it', async () => {
    server.use(
      http.post(`${BASE}/api/book-series/:id/match`, () =>
        HttpResponse.json(
          {
            error: 'another collection already has that provider identity',
            existingBookSeriesId: 1,
          },
          { status: 409 },
        ),
      ),
    );
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    await screen.findByTestId('collection-match-candidate-0');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await fireEvent.press(await screen.findByTestId('collection-match-confirm'));
    expect(await screen.findByTestId('collection-match-error')).toHaveTextContent(
      'Mistborn Era 1 is already matched to Mistborn Saga. Open it to add these titles there, or pick another saga.',
    );
    await fireEvent.press(screen.getByTestId('collection-match-open-existing'));
    expect(mockNav.replace).toHaveBeenCalledWith('BookSeriesDetail', { bookSeriesId: '1' });
    expect(mockNav.goBack).not.toHaveBeenCalled();
  });

  it('other match errors show no open action', async () => {
    server.use(
      http.post(`${BASE}/api/book-series/:id/match`, () =>
        HttpResponse.json({ error: 'content type mismatch' }, { status: 422 }),
      ),
    );
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    await screen.findByTestId('collection-match-candidate-0');
    await fireEvent.press(screen.getByTestId('collection-match-next'));
    await fireEvent.press(await screen.findByTestId('collection-match-confirm'));
    expect(await screen.findByTestId('collection-match-error')).toHaveTextContent(
      'content type mismatch',
    );
    expect(screen.queryByTestId('collection-match-open-existing')).toBeNull();
  });

  it('two panes: candidates left, the confirm preview right', async () => {
    mockWin.width = 1180;
    mockWin.height = 820;
    await wrap({ mode: 'match', contentType: 'ebook', bookSeriesId: 2 });
    const split = await screen.findByTestId('collection-match-split');
    await within(split).findByTestId('collection-match-candidate-0');
    expect(within(split).getByTestId('collection-match-preview')).toBeTruthy();
    expect(screen.queryByTestId('collection-match-next')).toBeNull();
    await fireEvent.press(screen.getByTestId('collection-match-confirm'));
    await waitFor(() => expect(mockNav.goBack).toHaveBeenCalled());
  });
});

it('members are told only admins can change collections', async () => {
  server.use(
    http.get(`${BASE}/api/mobile/me`, () =>
      HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'member' }),
    ),
  );
  await wrap({ mode: 'convert', contentType: 'ebook', seriesIds: [1] });
  expect(await screen.findByText('Only admins can change collections')).toBeTruthy();
  expect(screen.queryByTestId('collection-match-next')).toBeNull();
});
