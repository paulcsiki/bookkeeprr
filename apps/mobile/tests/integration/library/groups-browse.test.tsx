import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import Library from '@/screens/library/LibraryHome';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { server } from '../../mocks/server';
import { fixtureSeries } from '../../mocks/fixtures';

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

const BASE = 'https://srv';

// Shonen (root) ⊃ Classics. Vinland Saga sits in Shonen, Berserk in Classics,
// everything else stays ungrouped. seriesCount is recursive (server fact).
const GROUPS = [
  { id: 1, name: 'Shonen', parentId: null, path: 'Shonen', seriesCount: 2, subgroupCount: 1 },
  {
    id: 2,
    name: 'Classics',
    parentId: 1,
    path: 'Shonen / Classics',
    seriesCount: 1,
    subgroupCount: 0,
  },
];

const ROWS = fixtureSeries.map((s) =>
  s.title === 'Vinland Saga'
    ? { ...s, groupId: 1, groupPath: 'Shonen' }
    : s.title === 'Berserk'
      ? { ...s, groupId: 2, groupPath: 'Shonen / Classics' }
      : s,
);

beforeEach(() => {
  useLibraryFilter.getState().reset();
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: GROUPS })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows: ROWS, total: ROWS.length, page: 1, limit: 50 }),
    ),
  );
});

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Library />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

// Card testIDs (fixtures: 1 Vinland Saga, 2 Berserk, 3 Spice and Wolf, 5 The Expanse).
it('browse mode shows group cards, descends on tap, and pops via the back button', async () => {
  await wrap();

  // Root: the Shonen folder card + ungrouped series only.
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.getByText('1 group · 2 series')).toBeTruthy();
  expect(screen.getByTestId('grid-card-3')).toBeTruthy(); // ungrouped
  expect(screen.queryByTestId('grid-card-1')).toBeNull(); // inside Shonen
  expect(screen.queryByTestId('group-back-chip')).toBeNull();
  expect(screen.getByTestId('chip-all')).toBeTruthy();
  expect(screen.getByText('Long-press a title for more actions')).toBeTruthy();

  // Descend into Shonen: subgroup card + direct members; chips give way to a count.
  await fireEvent.press(screen.getByTestId('group-row-1'));
  await waitFor(() => expect(screen.getByTestId('group-back-chip')).toBeTruthy());
  expect(screen.getByTestId('group-row-2')).toBeTruthy(); // Classics
  expect(screen.getByTestId('grid-card-1')).toBeTruthy();
  expect(screen.queryByTestId('grid-card-2')).toBeNull(); // lives in the subgroup
  expect(screen.queryByTestId('grid-card-3')).toBeNull();
  expect(screen.queryByTestId('chip-all')).toBeNull();
  expect(screen.getByText('1 series in this group')).toBeTruthy();
  expect(screen.getByText('1 group · 1 series')).toBeTruthy();

  // Descend into Classics: the breadcrumb names the parent.
  await fireEvent.press(screen.getByTestId('group-row-2'));
  await waitFor(() => expect(screen.getByTestId('grid-card-2')).toBeTruthy());
  expect(screen.getByText('Shonen')).toBeTruthy(); // crumb
  expect(screen.queryByTestId('group-row-2')).toBeNull();

  // Pop back to Shonen, then to the root (chips return).
  await fireEvent.press(screen.getByTestId('group-back-chip'));
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('group-back-chip'));
  await waitFor(() => expect(screen.getByTestId('chip-all')).toBeTruthy());
  expect(screen.getByTestId('grid-card-3')).toBeTruthy();
}, 30_000);

it('the Library crumb jumps straight to the root', async () => {
  await wrap();
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  await fireEvent.press(screen.getByTestId('group-row-1'));
  await waitFor(() => expect(screen.getByTestId('group-row-2')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('group-row-2'));
  await waitFor(() => expect(screen.getByTestId('group-crumb-library')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('group-crumb-library'));
  await waitFor(() => expect(screen.getByTestId('chip-all')).toBeTruthy());
}, 30_000);

it('active facets switch to flat mode and hide the groups', async () => {
  useLibraryFilter.getState().setMon('monitored');
  await wrap();

  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.getByTestId('grid-card-2')).toBeTruthy();
  expect(screen.queryByTestId('group-row-1')).toBeNull();
  // Flat cards carry their group path; the removable facet chip shows.
  expect(screen.getByText('Shonen / Classics')).toBeTruthy();
  expect(screen.getByTestId('library-facet-mon')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('library-clear-facets'));
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy());
}, 30_000);

it('sorting alone keeps the groups (browse mode)', async () => {
  useLibraryFilter.getState().setSort('title:desc');
  await wrap();
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.getByText('Title, Z-A')).toBeTruthy();
}, 30_000);

it('a group holding only a book series counts it as a book series, not "1 series"', async () => {

  const groups = [
    ...GROUPS,
    { id: 3, name: 'Sci-fi', parentId: null, path: 'Sci-fi', seriesCount: 1, subgroupCount: 0 },
  ];
  const rows = ROWS.map((s) =>
    s.title === 'The Expanse' ? { ...s, groupId: 3, groupPath: 'Sci-fi' } : s,
  );
  const expanseId = rows.find((s) => s.title === 'The Expanse')!.id;
  const bookSeries = {
    id: 9,
    name: 'The Expanse',
    contentType: 'ebook',
    coverUrl: null,
    totalBooks: 9,
    memberCount: 1,
    source: 'googlebooks',
  };
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows, total: rows.length, page: 1, limit: 100 }),
    ),
    http.get(`${BASE}/api/book-series`, () => HttpResponse.json({ bookSeries: [bookSeries] })),
    http.get(`${BASE}/api/book-series/9`, () =>
      HttpResponse.json({
        ...bookSeries,
        description: null,
        books: [
          {
            position: 1,
            title: 'Leviathan Wakes',
            externalRef: 'exp-1',
            coverUrl: null,
            owned: true,
            seriesId: expanseId,
          },
        ],
      }),
    ),
  );
  await wrap();

  await waitFor(() => expect(screen.getByTestId('group-row-3')).toBeTruthy(), {
    timeout: 15_000,
  });
  await waitFor(() => expect(screen.getByText('1 book series')).toBeTruthy());

  await fireEvent.press(screen.getByTestId('group-row-3'));
  await waitFor(() => expect(screen.getByTestId('book-series-row-9')).toBeTruthy());
  expect(screen.getByText('1 book series')).toBeTruthy(); // the group's header line
}, 30_000);
