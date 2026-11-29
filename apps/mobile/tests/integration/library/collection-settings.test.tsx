/**
 * The series Settings tab's Collection row (ebook / audiobook, admin) against
 * MSW handlers shaped like the real /api/book-series routes: assign, move
 * (with `moved`), create-and-assign, remove, the 403 toast that keeps the
 * session, members seeing nothing, and the offline gate.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useToasts } from '@/state/toastStore';
import { useConnectivity } from '@/state/connectivityStore';
import type { SeriesDetail } from '@/api/schemas';
import { CollectionSetting } from '@/features/collections/CollectionSetting';
import { SettingsTab, useSeriesSettingsForm } from '@/features/series/SettingsTab';
import { server } from '../../mocks/server';

const BASE = 'https://srv';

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

type Summary = {
  id: number;
  name: string;
  contentType: 'ebook' | 'audiobook';
  coverUrl: null;
  totalBooks: number | null;
  memberCount: number;
  source: 'manual';
};

let collections: Summary[] = [];
let members: Map<number, number> = new Map(); // seriesId -> bookSeriesId
let posts: { url: string; body: unknown }[] = [];
let deletes: string[] = [];
let nextId = 50;

function detailOf(id: number) {
  const c = collections.find((x) => x.id === id)!;
  const books = [...members.entries()]
    .filter(([, b]) => b === id)
    .map(([sid]) => ({
      position: null,
      title: `Title ${sid}`,
      externalRef: null,
      coverUrl: null,
      owned: true,
      seriesId: sid,
    }));
  return { ...c, memberCount: books.length, description: null, books };
}

beforeEach(() => {
  collections = [
    {
      id: 1,
      name: 'Stormlight',
      contentType: 'ebook',
      coverUrl: null,
      totalBooks: 5,
      memberCount: 1,
      source: 'manual',
    },
    {
      id: 2,
      name: 'Mistborn',
      contentType: 'ebook',
      coverUrl: null,
      totalBooks: 7,
      memberCount: 0,
      source: 'manual',
    },
  ];
  members = new Map([[10, 1]]);
  nextId = 50;
  posts = [];
  deletes = [];
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  (tokenStore.clear as jest.Mock).mockClear();
  server.use(
    http.get(`${BASE}/api/book-series`, ({ request }) => {
      const ct = new URL(request.url).searchParams.get('contentType');
      return HttpResponse.json({
        bookSeries: collections.filter((c) => !ct || c.contentType === ct),
      });
    }),
    http.get(`${BASE}/api/book-series/:id`, ({ params }) =>
      HttpResponse.json(detailOf(Number(params.id))),
    ),
    http.post(`${BASE}/api/book-series`, async ({ request }) => {
      const body = (await request.json()) as { name: string; contentType: 'ebook' };
      posts.push({ url: '/api/book-series', body });
      const created: Summary = {
        id: nextId++,
        name: body.name,
        contentType: body.contentType,
        coverUrl: null,
        totalBooks: null,
        memberCount: 0,
        source: 'manual',
      };
      collections = [...collections, created];
      return HttpResponse.json(created, { status: 201 });
    }),
    http.post(`${BASE}/api/book-series/:id/members`, async ({ params, request }) => {
      const id = Number(params.id);
      const body = (await request.json()) as { seriesId: number; position?: number | null };
      posts.push({ url: `/api/book-series/${id}/members`, body });
      const prev = members.get(body.seriesId);
      members.set(body.seriesId, id);
      return HttpResponse.json({
        ...detailOf(id),
        moved: prev !== undefined && prev !== id ? [{ fromBookSeriesId: prev }] : [],
      });
    }),
    http.delete(`${BASE}/api/book-series/:id/members/:seriesId`, ({ params }) => {
      deletes.push(`/api/book-series/${params.id}/members/${params.seriesId}`);
      members.delete(Number(params.seriesId));
      return HttpResponse.json({ ok: true });
    }),
  );
});

function series(over: Partial<SeriesDetail> = {}): SeriesDetail {
  return {
    id: 10,
    title: 'The Way of Kings',
    contentType: 'ebook',
    coverUrl: null,
    monitored: true,
    volumes: 1,
    downloaded: 1,
    description: null,
    author: null,
    startYear: null,
    volumesList: [],
    hydrating: false,
    bookSeries: { id: 1, name: 'Stormlight', position: 1, linkSource: 'manual' },
    ...over,
  } as SeriesDetail;
}

async function renderRow(s: SeriesDetail) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <CollectionSetting s={s} />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const lastToast = () => useToasts.getState().toasts.at(-1)?.message;

async function openSheet() {
  await fireEvent.press(await screen.findByTestId('collection-row'));
  await screen.findByTestId('collection-sheet');
  await screen.findByTestId('collection-option-2');
}

describe('Collection row', () => {
  it('shows the collection and book number from series.bookSeries', async () => {
    await renderRow(series());
    expect(await screen.findByTestId('collection-row-value')).toHaveTextContent(
      'Stormlight · Book 1',
    );
  });

  it('falls back to the member map when the server has no bookSeries field', async () => {
    await renderRow(series({ bookSeries: undefined }));
    await waitFor(() =>
      expect(screen.getByTestId('collection-row-value')).toHaveTextContent('Stormlight'),
    );
  });

  it('moving to another collection POSTs members and toasts where it moved from', async () => {
    await renderRow(series());
    await openSheet();
    await fireEvent.press(screen.getByTestId('collection-option-2'));
    await waitFor(() => expect(lastToast()).toBe('Moved from Stormlight'));
    // Book 1 in Stormlight means nothing in Mistborn: the move starts without a position.
    expect(posts).toEqual([
      { url: '/api/book-series/2/members', body: { seriesId: 10, position: null } },
    ]);
  });

  it('a position typed before moving goes with the move', async () => {
    await renderRow(series());
    await openSheet();
    await fireEvent.changeText(screen.getByTestId('collection-position'), '4');
    await fireEvent.press(screen.getByTestId('collection-option-2'));
    await waitFor(() => expect(lastToast()).toBe('Moved from Stormlight'));
    expect(posts).toEqual([
      { url: '/api/book-series/2/members', body: { seriesId: 10, position: 4 } },
    ]);
  });

  it('create then a failed assign keeps the new collection and says so', async () => {
    members = new Map();
    server.use(
      http.post(`${BASE}/api/book-series/:id/members`, () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
    );
    await renderRow(series({ bookSeries: null }));
    await openSheet();
    await fireEvent.press(screen.getByTestId('collection-new'));
    await fireEvent.changeText(screen.getByTestId('collection-new-name'), 'Cosmere');
    await fireEvent.press(screen.getByTestId('collection-new-create'));
    expect(await screen.findByTestId('collection-sheet-error')).toHaveTextContent(
      'Created Cosmere, but couldn’t add this title to it. Pick it in the list to try again.',
    );
    // Nothing is deleted back; the new collection is offered in the list.
    expect(deletes).toEqual([]);
    expect(await screen.findByTestId('collection-option-50')).toBeTruthy();
  });

  it('assigns a standalone title with the typed position', async () => {
    members = new Map();
    await renderRow(series({ bookSeries: null }));
    expect(await screen.findByTestId('collection-row-value')).toHaveTextContent('None');
    await openSheet();
    await fireEvent.changeText(screen.getByTestId('collection-position'), '3');
    await fireEvent.press(screen.getByTestId('collection-option-2'));
    await waitFor(() => expect(lastToast()).toBe('Added to Mistborn'));
    expect(posts).toEqual([
      { url: '/api/book-series/2/members', body: { seriesId: 10, position: 3 } },
    ]);
  });

  it('creates a collection then assigns the title to it', async () => {
    members = new Map();
    await renderRow(series({ bookSeries: null }));
    await openSheet();
    await fireEvent.press(screen.getByTestId('collection-new'));
    await fireEvent.changeText(screen.getByTestId('collection-new-name'), 'Cosmere');
    await fireEvent.press(screen.getByTestId('collection-new-create'));
    await waitFor(() => expect(lastToast()).toBe('Created Cosmere'));
    expect(posts).toEqual([
      { url: '/api/book-series', body: { name: 'Cosmere', contentType: 'ebook' } },
      { url: '/api/book-series/50/members', body: { seriesId: 10, position: null } },
    ]);
  });

  it('removes the title from its collection', async () => {
    await renderRow(series());
    await openSheet();
    await fireEvent.press(screen.getByTestId('collection-remove'));
    await waitFor(() => expect(lastToast()).toBe('Removed from Stormlight'));
    expect(deletes).toEqual(['/api/book-series/1/members/10']);
  });

  it('a 403 shows the admin-only toast and keeps the session', async () => {
    server.use(
      http.post(`${BASE}/api/book-series/:id/members`, () =>
        HttpResponse.json({ message: 'Forbidden' }, { status: 403 }),
      ),
    );
    await renderRow(series());
    await openSheet();
    await fireEvent.press(screen.getByTestId('collection-option-2'));
    await waitFor(() => expect(lastToast()).toBe('Only admins can change collections'));
    expect(tokenStore.clear).not.toHaveBeenCalled();
    expect(screen.getByTestId('collection-row')).toBeTruthy();
  });

  it('offline: the write is gated and nothing is sent', async () => {
    await renderRow(series());
    await openSheet();
    await act(async () => {
      useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    });
    await fireEvent.press(screen.getByTestId('collection-option-2'));
    await waitFor(() => expect(lastToast()).toBe('Unavailable offline'));
    expect(posts).toEqual([]);
  });

  it('members see no collection row', async () => {
    server.use(
      http.get(`${BASE}/api/mobile/me`, () =>
        HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'member' }),
      ),
    );
    await renderRow(series());
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByTestId('collection-row')).toBeNull();
  });

  it('manga never gets a collection row', async () => {
    await renderRow(series({ contentType: 'manga', bookSeries: undefined }));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByTestId('collection-row')).toBeNull();
  });
});

function Tab({ s }: { s: SeriesDetail }) {
  const form = useSeriesSettingsForm(s);
  return <SettingsTab s={s} form={form} onMoveGroup={() => undefined} onDelete={() => undefined} />;
}

describe('Settings tab', () => {
  it('puts the Collection row in Organization for an ebook', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <Tab s={series({ rootPath: '/books/x' })} />
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByTestId('collection-row')).toBeTruthy();
    expect(screen.getByTestId('series-group-row')).toBeTruthy();
  });
});
