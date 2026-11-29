import { act, renderHook } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { ApiError } from '@/api/client';
import { resetDiscoverAdds } from '@/state/discoverAddStore';
import { useToasts } from '@/state/toastStore';

const mockDispatch = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  NavigationContext: jest.requireActual<typeof import('react')>('react').createContext({
    getState: () => ({ routeNames: ['Library', 'Discover'] }),
    getParent: () => undefined,
    dispatch: (...a: unknown[]) => mockDispatch(...a),
  }),
}));

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      status: 'authenticated',
      creds: {
        serverUrl: 'https://srv',
        token: 't',
        refreshToken: 'r',
        expiresAt: '2999-01-01T00:00:00Z',
        certFingerprint: null,
      },
    },
    signOut: jest.fn(),
  }),
}));

const mockMutateAsync = jest.fn();
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutateAsync: mockMutateAsync }),
}));
let mockProfiles: { id: number; name: string; isDefault?: boolean }[] | undefined = [
  { id: 4, name: 'Default', isDefault: true },
];
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({ data: mockProfiles, isLoading: false }),
  defaultProfileId: (p: { id: number; isDefault?: boolean }[] | undefined) =>
    p && p.length ? (p.find((x) => x.isDefault) ?? p[0])!.id : undefined,
}));

import { useDiscoverAdd, showAddedToast } from '@/features/discover/useDiscoverAdd';

const HIT = { contentType: 'manga' as const, sourceId: '42', title: 'Berserk' };

beforeEach(() => {
  resetDiscoverAdds();
  useToasts.setState({ toasts: [] });
  mockMutateAsync.mockReset();
  mockProfiles = [{ id: 4, name: 'Default', isDefault: true }];
});

it('quick add: default profile, Library root, flips to added and toasts', async () => {
  mockMutateAsync.mockResolvedValue({ id: 1 });
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  expect(mockMutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({ anilistId: 42, qualityProfileId: 4, monitoring: 'auto' }),
  );
  expect(mockMutateAsync.mock.calls[0][0]).not.toHaveProperty('groupId');
  expect(result.current.stateOf(HIT)).toBe('added');
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Added "Berserk"');
});

it('add with choices passes the group and options', async () => {
  mockMutateAsync.mockResolvedValue({ id: 1 });
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT, {
      profileId: 9,
      groupId: 3,
      options: { monitoring: 'none', granularity: 'chapter' },
    });
  });
  expect(mockMutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      qualityProfileId: 9,
      groupId: 3,
      monitoring: 'none',
      granularity: 'chapter',
    }),
  );
});

it('a failed add explains the cause in plain words and shows the retry state', async () => {
  mockMutateAsync.mockRejectedValue(
    new ApiError(422, { error: 'invalid groupId', detail: 'library group 12 does not exist' }, 'x'),
  );
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  expect(result.current.stateOf(HIT)).toBe('error');
  expect(result.current.errorOf(HIT)).toBe('That group was deleted. Pick another in Add options.');
  expect(useToasts.getState().toasts.at(-1)).toMatchObject({
    message: 'Couldn\'t add "Berserk"',
    tone: 'err',
  });
});

it('a 409 marks the result as in the library and offers the existing series', async () => {
  mockMutateAsync.mockRejectedValue(
    new ApiError(409, { error: 'series already exists', id: 77 }, 'x'),
  );
  const { result } = await renderHook(() => useDiscoverAdd());
  let ok = false;
  await act(async () => {
    ok = await result.current.add(HIT);
  });
  expect(ok).toBe(true);
  expect(result.current.stateOf(HIT)).toBe('added');
  expect(result.current.seriesIdOf(HIT)).toBe(77);
  const last = useToasts.getState().toasts.at(-1)!;
  expect(last.message).toBe('"Berserk" is already in your library');
  expect(last.action?.label).toBe('View series');
});

it('a 409 from a collection add offers to put the existing series in that collection', async () => {
  let posted: { url: string; body: unknown } | null = null;
  server.use(
    http.post('https://srv/api/book-series/:id/members', async ({ request }) => {
      posted = { url: request.url, body: await request.json() };
      return HttpResponse.json({ ok: true });
    }),
  );
  mockMutateAsync.mockRejectedValue(
    new ApiError(409, { error: 'series already exists', id: 77 }, 'x'),
  );
  const BOOK = { contentType: 'ebook' as const, sourceId: '9', title: 'Oathbringer' };
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(BOOK, { options: { bookSeriesId: 3 } });
  });
  const offer = useToasts.getState().toasts.at(-1)!;
  expect(offer.message).toBe('"Oathbringer" is already in your library');
  expect(offer.action?.label).toBe('Add to collection');
  await act(async () => {
    offer.action!.onPress();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(posted).toEqual({
    url: 'https://srv/api/book-series/3/members',
    body: { seriesId: 77 },
  });
  expect(useToasts.getState().toasts.at(-1)!.message).toBe('Added "Oathbringer" to the collection');
});

// MD2-5: a 409 without an id falls back to the result's own library series,
// and when neither is known the tile is not marked added (nothing to open).
it('a 409 without an id falls back to inLibSeriesId', async () => {
  mockMutateAsync.mockRejectedValue(new ApiError(409, { error: 'conflict' }, 'x'));
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add({ ...HIT, inLibSeriesId: 55 });
  });
  expect(result.current.stateOf(HIT)).toBe('added');
  expect(result.current.seriesIdOf(HIT)).toBe(55);
  expect(useToasts.getState().toasts.at(-1)?.action?.label).toBe('View series');
});

it('a 409 with no known series only toasts', async () => {
  mockMutateAsync.mockRejectedValue(new ApiError(409, { error: 'conflict' }, 'x'));
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  expect(result.current.stateOf(HIT)).toBe('idle');
  const last = useToasts.getState().toasts.at(-1)!;
  expect(last.message).toBe('"Berserk" is already in your library');
  expect(last.action).toBeUndefined();
});

it('no quality profile: fails without calling the server', async () => {
  mockProfiles = [];
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  expect(mockMutateAsync).not.toHaveBeenCalled();
  expect(result.current.errorOf(HIT)).toBe('No quality profile set up yet.');
});

it('a result already in the library reads as added', async () => {
  const { result } = await renderHook(() => useDiscoverAdd());
  expect(result.current.stateOf({ ...HIT, inLib: true })).toBe('added');
});

it('toasts per content type with a View series action that opens the new series', async () => {
  mockMutateAsync.mockResolvedValue({ id: 12 });
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.sub).toBe('Watching for new volumes. Earlier volumes are not monitored.');
  expect(t.action?.label).toBe('View series');
  mockDispatch.mockClear();
  t.action!.onPress();
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mockDispatch.mock.calls[0][0])).toContain('"seriesId":"12"');
});

// Quick add sends `auto`; a reply that carries the row says what the server chose.
it('quick add toasts the monitoring the server resolved', async () => {
  mockMutateAsync.mockResolvedValue({ id: 13, monitoring: 'all' });
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  expect(useToasts.getState().toasts.at(-1)!.sub).toBe('Searching for releases now.');
});

it('an explicit all choice says searching for releases; no id means no action', async () => {
  mockMutateAsync.mockResolvedValue({});
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT, { options: { monitoring: 'all' } });
  });
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.sub).toBe('Searching for releases now.');
  expect(t.action).toBeUndefined();
  expect(t.durationMs).toBe(3000);
});

it('from the root stack (Search) the action leaves search and opens the series', () => {
  const goBack = jest.fn();
  const navigate = jest.fn();
  const rootNav = {
    getState: () => ({ routeNames: ['Onboarding', 'App', 'Search'] }),
    getParent: () => undefined,
    goBack,
    navigate,
  };
  showAddedToast(rootNav, 'Berserk', 'manga', 'future', { id: 5 });
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.action?.label).toBe('View series');
  // Long enough to reach the action.
  expect(t.durationMs).toBe(6000);
  t.action!.onPress();
  expect(goBack).toHaveBeenCalled();
  expect(JSON.stringify(navigate.mock.calls[0])).toContain('"seriesId":"5"');
});

it('remembers the created series id with the added mark', async () => {
  mockMutateAsync.mockResolvedValue({ id: 31 });
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(HIT);
  });
  expect(result.current.seriesIdOf(HIT)).toBe(31);
});

describe('Apple Books / NYT / LibriVox audiobooks', () => {
  const TILE = {
    contentType: 'audio' as const,
    sourceId: 'itunes:123',
    title: 'Project Hail Mary',
    author: 'Andy Weir',
  };

  it('adds by the Audible ASIN when one matches', async () => {
    let asked = '';
    server.use(
      http.get('https://srv/api/discover/resolve-audiobook', ({ request }) => {
        asked = new URL(request.url).search;
        return HttpResponse.json({
          result: {
            asin: 'B08G9PRS1K',
            title: 'Project Hail Mary',
            author: 'Andy Weir',
            coverUrl: 'https://img/phm.jpg',
          },
        });
      }),
    );
    mockMutateAsync.mockResolvedValue({ id: 1 });
    const { result } = await renderHook(() => useDiscoverAdd());
    await act(async () => {
      await result.current.add(TILE);
    });
    expect(new URLSearchParams(asked).get('title')).toBe('Project Hail Mary');
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'audiobook',
        asin: 'B08G9PRS1K',
        coverUrl: 'https://img/phm.jpg',
      }),
    );
  });

  it('adds title-keyed when Audible has no match', async () => {
    server.use(
      http.get('https://srv/api/discover/resolve-audiobook', () =>
        HttpResponse.json({ result: null }),
      ),
    );
    mockMutateAsync.mockResolvedValue({ id: 1 });
    const { result } = await renderHook(() => useDiscoverAdd());
    await act(async () => {
      await result.current.add(TILE);
    });
    expect(mockMutateAsync.mock.calls[0][0]).not.toHaveProperty('asin');
    expect(mockMutateAsync.mock.calls[0][0]).toMatchObject({ title: 'Project Hail Mary' });
  });
});

// MD3-3: the add-body error reaches the user in its own words, with no request.
it('a comic without a ComicVine id explains itself and sends nothing', async () => {
  const comic = { contentType: 'comic' as const, sourceId: 'cv:abc', title: 'Saga' };
  const { result } = await renderHook(() => useDiscoverAdd());
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.add(comic);
  });
  expect(ok).toBe(false);
  expect(mockMutateAsync).not.toHaveBeenCalled();
  expect(result.current.errorOf(comic)).toBe("This result can't be added as a comic.");
});

// MD2-5 cosmetic: a 409 with no known series added nothing, so it is not a success.
it('a 409 with no known series resolves false', async () => {
  mockMutateAsync.mockRejectedValue(new ApiError(409, { error: 'conflict' }, 'x'));
  const { result } = await renderHook(() => useDiscoverAdd());
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.add(HIT);
  });
  expect(ok).toBe(false);
});

// MD3-2: the description is forwarded from the result to the add body.
it('forwards a book description', async () => {
  mockMutateAsync.mockResolvedValue({ id: 1 });
  const book = {
    contentType: 'ebook' as const,
    sourceId: 'OL1W',
    title: 'Dune',
    description: 'Spice.',
  };
  const { result } = await renderHook(() => useDiscoverAdd());
  await act(async () => {
    await result.current.add(book);
  });
  expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ description: 'Spice.' }));
});

describe('joining a collection (a missing-book search)', () => {
  const BOOK = { contentType: 'ebook' as const, sourceId: 'OL1W', title: 'Oathbringer' };

  it('sends bookSeriesId and names the collection in the toast', async () => {
    mockMutateAsync.mockResolvedValue({
      id: 5,
      bookSeries: { id: 3, name: 'Stormlight', position: null, linkSource: 'manual', moved: [] },
    });
    const { result } = await renderHook(() => useDiscoverAdd());
    await act(async () => {
      await result.current.add(BOOK, { options: { bookSeriesId: 3 } });
    });
    expect(mockMutateAsync.mock.calls[0][0]).toMatchObject({
      contentType: 'ebook',
      bookSeriesId: 3,
    });
    expect(useToasts.getState().toasts.at(-1)?.message).toBe('Added "Oathbringer" to Stormlight');
  });

  it('never sends bookSeriesId for a manga body', async () => {
    mockMutateAsync.mockResolvedValue({ id: 1 });
    const { result } = await renderHook(() => useDiscoverAdd());
    await act(async () => {
      await result.current.add(HIT, { options: { bookSeriesId: 3 } });
    });
    expect(mockMutateAsync.mock.calls[0][0]).not.toHaveProperty('bookSeriesId');
  });

  it('a deleted collection says so: the server created nothing', async () => {
    mockMutateAsync.mockRejectedValue(
      new ApiError(
        404,
        { error: 'book series 3 does not exist', code: 'book-series-not-found' },
        'x',
      ),
    );
    const { result } = await renderHook(() => useDiscoverAdd());
    let ok = true;
    await act(async () => {
      ok = await result.current.add(BOOK, { options: { bookSeriesId: 3 } });
    });
    expect(ok).toBe(false);
    expect(result.current.errorOf(BOOK)).toBe(
      'That collection no longer exists. Nothing was added.',
    );
  });
});
