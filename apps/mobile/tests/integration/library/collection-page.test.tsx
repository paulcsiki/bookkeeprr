/**
 * The collection page's admin actions: the More button (`bs-more`) and its
 * Edit / Match / Add titles / Delete actions, on the phone and in the tablet
 * hero pane; members see none of them. Plus the missing-book hand-off copy.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BookSeriesDetail from '@/screens/library/BookSeriesDetail';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useToasts } from '@/state/toastStore';
import { useConnectivity } from '@/state/connectivityStore';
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
const mockNavigate = jest.fn();
const mockPopToTop = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      popToTop: mockPopToTop,
    }),
    useRoute: () => ({ params: { bookSeriesId: '1' } }),
  };
});

const detail = {
  id: 1,
  name: 'Stormlight',
  contentType: 'ebook',
  coverUrl: null,
  totalBooks: 3,
  memberCount: 2,
  source: 'manual',
  description: 'Epic.',
  books: [
    {
      position: 1,
      title: 'The Way of Kings',
      externalRef: null,
      coverUrl: null,
      owned: true,
      seriesId: 101,
    },
    {
      position: 2,
      title: 'Words of Radiance',
      externalRef: null,
      coverUrl: null,
      owned: true,
      seriesId: 102,
    },
    {
      position: 3,
      title: 'Oathbringer',
      externalRef: null,
      coverUrl: null,
      owned: false,
      seriesId: null,
    },
  ],
};

let patches: unknown[] = [];
let deleted: string[] = [];

beforeEach(() => {
  mockWin.width = 390;
  mockWin.height = 844;
  mockNavigate.mockClear();
  mockPopToTop.mockClear();
  (tokenStore.clear as jest.Mock).mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  patches = [];
  deleted = [];
  server.use(
    http.get(`${BASE}/api/book-series/1`, () => HttpResponse.json(detail)),
    http.patch(`${BASE}/api/book-series/1`, async ({ request }) => {
      patches.push(await request.json());
      return HttpResponse.json({ ...detail, name: 'Renamed' });
    }),
    http.delete(`${BASE}/api/book-series/1`, () => {
      deleted.push('/api/book-series/1');
      return HttpResponse.json({ ok: true });
    }),
  );
});

async function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <BookSeriesDetail />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const lastToast = () => useToasts.getState().toasts.at(-1)?.message;
const SLOW = { timeout: 3000 } as const;

describe('collection page admin actions (phone)', () => {
  it('Edit PATCHes only the changed fields', async () => {
    await wrap();
    await fireEvent.press(await screen.findByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-edit'));
    const name = await screen.findByTestId('bs-edit-name', {}, SLOW);
    await fireEvent.changeText(name, 'Renamed');
    await fireEvent.press(screen.getByTestId('bs-edit-save'));
    await waitFor(() => expect(lastToast()).toBe('Collection saved'));
    expect(patches).toEqual([{ name: 'Renamed' }]);
  });

  it('Delete confirms, deletes and pops to the Library', async () => {
    await wrap();
    await fireEvent.press(await screen.findByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-delete'));
    const sheet = await screen.findByTestId('bs-delete-sheet', {}, SLOW);
    expect(
      within(sheet).getByText(
        'The 2 books stay in your library. Titles grouped automatically won’t be grouped again.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bs-delete-confirm'));
    await waitFor(() => expect(mockPopToTop).toHaveBeenCalled());
    expect(deleted).toEqual(['/api/book-series/1']);
    expect(lastToast()).toBe('Deleted Stormlight');
  });

  it('Delete keeps the page on screen while it pops (no refetch, no not-found flash)', async () => {
    let gets = 0;
    server.use(
      http.get(`${BASE}/api/book-series/1`, () => {
        gets += 1;
        return HttpResponse.json(detail);
      }),
    );
    await wrap();
    await fireEvent.press(await screen.findByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-delete'));
    await fireEvent.press(await screen.findByTestId('bs-delete-confirm', {}, SLOW));
    await waitFor(() => expect(mockPopToTop).toHaveBeenCalled());
    const before = gets;
    await new Promise((r) => setTimeout(r, 100));
    expect(gets).toBe(before);
    expect(screen.getByTestId('bs-hero')).toBeTruthy();
    expect(screen.queryByText('Couldn’t load this collection')).toBeNull();
  });

  it('offline: Delete is gated and nothing is sent', async () => {
    await wrap();
    await fireEvent.press(await screen.findByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-delete'));
    const confirm = await screen.findByTestId('bs-delete-confirm', {}, SLOW);
    await act(async () => {
      useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    });
    await fireEvent.press(confirm);
    await waitFor(() => expect(lastToast()).toBe('Unavailable offline'));
    expect(deleted).toEqual([]);
    expect(mockPopToTop).not.toHaveBeenCalled();
  });

  it('offline: Refresh is gated like every other collection write', async () => {
    const refreshed: string[] = [];
    server.use(
      http.post(`${BASE}/api/book-series/:id/refresh`, ({ params }) => {
        refreshed.push(String(params.id));
        return HttpResponse.json({ ok: true, enqueued: true }, { status: 202 });
      }),
    );
    await wrap();
    const btn = await screen.findByTestId('btn-refresh-series', {}, SLOW);
    await act(async () => {
      useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    });
    await fireEvent.press(btn);
    await waitFor(() => expect(lastToast()).toBe('Unavailable offline'));
    expect(refreshed).toEqual([]);
  });

  it('a 403 on delete toasts the admin line and keeps the session', async () => {
    server.use(
      http.delete(`${BASE}/api/book-series/1`, () =>
        HttpResponse.json({ message: 'Forbidden' }, { status: 403 }),
      ),
    );
    await wrap();
    await fireEvent.press(await screen.findByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-delete'));
    await fireEvent.press(await screen.findByTestId('bs-delete-confirm', {}, SLOW));
    await waitFor(() => expect(lastToast()).toBe('Only admins can change collections'));
    expect(mockPopToTop).not.toHaveBeenCalled();
    expect(tokenStore.clear).not.toHaveBeenCalled();
  });

  it('Match and Add titles open the CollectionMatch screen', async () => {
    await wrap();
    await fireEvent.press(await screen.findByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-match'));
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('CollectionMatch', {
        mode: 'match',
        contentType: 'ebook',
        bookSeriesId: 1,
      }),
    );
    await fireEvent.press(screen.getByTestId('bs-more'));
    await fireEvent.press(await screen.findByTestId('bs-add'));
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('CollectionMatch', {
        mode: 'add',
        contentType: 'ebook',
        bookSeriesId: 1,
      }),
    );
  });

  it('an admin’s missing book hands off to Discover carrying the collection it joins', async () => {
    await wrap();
    await fireEvent.press(await screen.findByTestId('missing-book-add'));
    expect(mockNavigate).toHaveBeenCalledWith('Search', {
      scope: 'discover',
      type: 'ebook',
      q: 'Oathbringer',
      collection: { id: 1, name: 'Stormlight', contentType: 'ebook' },
    });
    expect(lastToast()).toBe('Books you add there join Stormlight.');
  });

  it('a member’s missing book relies on detection and says it joins once matched', async () => {
    server.use(
      http.get(`${BASE}/api/mobile/me`, () =>
        HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'member' }),
      ),
    );
    await wrap();
    await screen.findByTestId('bs-hero');
    await new Promise((r) => setTimeout(r, 100));
    await fireEvent.press(await screen.findByTestId('missing-book-add'));
    expect(mockNavigate).toHaveBeenCalledWith('Search', {
      scope: 'discover',
      type: 'ebook',
      q: 'Oathbringer',
    });
    expect(lastToast()).toBe('Once it’s added and matched, it joins Stormlight.');
  });

  it('members get no More button', async () => {
    server.use(
      http.get(`${BASE}/api/mobile/me`, () =>
        HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'member' }),
      ),
    );
    await wrap();
    await screen.findByTestId('bs-hero');
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByTestId('bs-more')).toBeNull();
  });
});

describe('collection page admin actions (tablet)', () => {
  it('two panes: the More button sits in the hero pane', async () => {
    mockWin.width = 1180;
    mockWin.height = 820;
    await wrap();
    const hero = await screen.findByTestId('bs-hero');
    await waitFor(() => expect(within(hero).getByTestId('bs-more')).toBeTruthy());
    expect(screen.getAllByTestId('bs-more')).toHaveLength(1);
  });
});
