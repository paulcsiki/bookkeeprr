import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider } from '@/components/kit';
import { resetDiscoverAdds, setAddState } from '@/state/discoverAddStore';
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

const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: mockTabDispatch }),
    }),
  };
});
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({
    data: [
      { id: 1, name: 'Default', isDefault: true },
      { id: 2, name: 'Digital only' },
    ],
    isLoading: false,
  }),
  defaultProfileId: (p: { id: number }[] | undefined) => p?.[0]?.id,
}));

import { DiscoverDetailSheet } from '@/screens/discover/DiscoverDetailSheet';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';

const BASE = 'https://srv';
const inLibResult: DiscoverResultItem = {
  contentType: 'manga',
  sourceId: 'src-1',
  title: 'Solo Leveling',
  author: 'Chugong',
  year: 2018,
  isbn: null,
  coverUrl: null,
  source: 'anilist',
  detail: null,
  inLib: true,
  inLibSeriesId: 7,
  sources: null,
  malId: null,
};
const newManga: DiscoverResultItem = {
  ...inLibResult,
  sourceId: '42',
  title: 'Berserk',
  inLib: false,
  inLibSeriesId: null,
};

const series7 = {
  id: 7,
  title: 'Solo Leveling',
  contentType: 'manga',
  coverUrl: null,
  monitored: true,
  volumes: 27,
  downloaded: 12,
  status: 'releasing',
  granularity: 'volume',
  totalVolumes: 27,
  groupId: null,
  groupPath: '',
  description: null,
  author: null,
  startYear: null,
  volumesList: [],
};

function renderWith(node: ReactNode, platform: 'ios' | 'android' = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>{node}</QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

let posted: Record<string, unknown> | null = null;
beforeEach(() => {
  mockTabDispatch.mockClear();
  resetDiscoverAdds();
  posted = null;
  server.use(
    http.get(`${BASE}/api/discover/detail`, () =>
      HttpResponse.json({
        description: 'A synopsis.',
        totalVolumes: 27,
        totalChapters: 200,
        genres: ['Action', 'Fantasy'],
      }),
    ),
    http.get(`${BASE}/api/library/groups`, () =>
      HttpResponse.json({
        groups: [
          {
            id: 3,
            name: 'Shonen',
            parentId: null,
            path: 'Shonen',
            seriesCount: 2,
            subgroupCount: 0,
          },
        ],
      }),
    ),
    http.post(`${BASE}/api/series`, async ({ request }) => {
      posted = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 99 }, { status: 201 });
    }),
  );
});

describe('in library', () => {
  it('Open in library navigates and closes', async () => {
    server.use(http.get(`${BASE}/api/series/7`, () => HttpResponse.json(series7)));
    const onClose = jest.fn();
    await renderWith(<DiscoverDetailSheet result={inLibResult} onClose={onClose} />);
    await waitFor(() => expect(screen.getByTestId('btn-open-in-library')).toBeTruthy());
    expect(screen.getByText('Already in your library.')).toBeTruthy();
    expect(screen.queryByTestId('discover-add-options')).toBeNull();
    await fireEvent.press(screen.getByTestId('btn-open-in-library'));
    expect(onClose).toHaveBeenCalled();
    expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"seriesId":"7"');
  });

  it('shows the owned summary from the library copy', async () => {
    server.use(http.get(`${BASE}/api/series/7`, () => HttpResponse.json(series7)));
    await renderWith(<DiscoverDetailSheet result={inLibResult} onClose={jest.fn()} />);
    await waitFor(() =>
      expect(screen.getByTestId('discover-detail-owned-summary')).toHaveTextContent(/12 \/ 27/),
    );
  });

  it('offers Add again when the library copy is gone (404)', async () => {
    server.use(http.get(`${BASE}/api/series/7`, () => new HttpResponse('nf', { status: 404 })));
    await renderWith(<DiscoverDetailSheet result={inLibResult} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('discover-detail-add')).toBeTruthy());
    expect(screen.queryByTestId('btn-open-in-library')).toBeNull();
    expect(screen.queryByTestId('discover-detail-inlib-pill')).toBeNull();
  });

  it('offers Add when the result is marked in library but carries no series id', async () => {
    await renderWith(
      <DiscoverDetailSheet result={{ ...inLibResult, inLibSeriesId: null }} onClose={jest.fn()} />,
    );
    expect(screen.getByTestId('discover-detail-add')).toBeTruthy();
    expect(screen.queryByText('Already in your library.')).toBeNull();
  });

  it('a local add without a server id still opens the series it created', async () => {
    setAddState('manga:42', 'added', undefined, '99');
    server.use(http.get(`${BASE}/api/series/99`, () => HttpResponse.json({ ...series7, id: 99 })));
    await renderWith(<DiscoverDetailSheet result={newManga} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('btn-open-in-library')).toBeTruthy());
  });

  it('keeps the link usable on a transient error', async () => {
    let hits = 0;
    server.use(
      http.get(`${BASE}/api/series/7`, () => {
        hits += 1;
        return new HttpResponse('boom', { status: 500 });
      }),
    );
    await renderWith(<DiscoverDetailSheet result={inLibResult} onClose={jest.fn()} />);
    await waitFor(() => expect(hits).toBeGreaterThan(0));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.getByTestId('btn-open-in-library')).toBeTruthy();
  });

  it('Search passes its own open handler', async () => {
    server.use(http.get(`${BASE}/api/series/7`, () => HttpResponse.json(series7)));
    const onOpenSeries = jest.fn();
    await renderWith(
      <DiscoverDetailSheet result={inLibResult} onClose={jest.fn()} onOpenSeries={onOpenSeries} />,
    );
    await waitFor(() => expect(screen.getByTestId('btn-open-in-library')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-open-in-library'));
    expect(onOpenSeries).toHaveBeenCalledWith(7);
    expect(mockTabDispatch).not.toHaveBeenCalled();
  });
});

describe('details', () => {
  it('renders count tiles, genres, synopsis and credits', async () => {
    await renderWith(<DiscoverDetailSheet result={newManga} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('200 chapters')).toBeTruthy());
    expect(screen.getByLabelText('27 volumes')).toBeTruthy();
    expect(screen.getByText('Action')).toBeTruthy();
    expect(screen.getByText('A synopsis.')).toBeTruthy();
    expect(screen.getByText('Chugong')).toBeTruthy();
    expect(screen.getByText('AniList')).toBeTruthy();
  });
});

describe('NovelUpdates', () => {
  it('skips the detail request and says details are unavailable', async () => {
    let asked = false;
    server.use(
      http.get(`${BASE}/api/discover/detail`, () => {
        asked = true;
        return HttpResponse.json({ error: 'unknown source' }, { status: 400 });
      }),
    );
    const nu: DiscoverResultItem = {
      ...newManga,
      contentType: 'novel',
      source: 'novelupdates',
      sourceId: 'nu:mushoku',
      title: 'Mushoku Tensei',
    };
    await renderWith(<DiscoverDetailSheet result={nu} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('discover-detail-unavailable')).toBeTruthy());
    expect(screen.getByText('Details unavailable for this source.')).toBeTruthy();
    expect(asked).toBe(false);
  });
});

describe('add', () => {
  it('quick path: Add to library posts the defaults and closes', async () => {
    const onClose = jest.fn();
    await renderWith(<DiscoverDetailSheet result={newManga} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('discover-detail-add'));
    // The configure sheet defaults to All, like the web sheets.
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted).toMatchObject({ anilistId: 42, qualityProfileId: 1, monitoring: 'all' });
    expect(posted).not.toHaveProperty('groupId');
    expect(posted).not.toHaveProperty('rootPath');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('manga options: folder, monitoring, track by, profile and group reach the body', async () => {
    await renderWith(<DiscoverDetailSheet result={newManga} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('discover-add-options'));
    await fireEvent.changeText(screen.getByTestId('discover-add-folder'), '/media/manga/Berserk');
    await fireEvent.press(screen.getByTestId('discover-monitor-all'));
    await fireEvent.press(screen.getByTestId('discover-track-chapter'));
    await fireEvent.press(screen.getByTestId('discover-profile-2'));
    await waitFor(() => expect(screen.getByTestId('discover-group-3')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('discover-group-3'));
    expect(screen.queryByTestId('discover-nu-slug')).toBeNull();
    await fireEvent.press(screen.getByTestId('discover-detail-add'));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted).toMatchObject({
      rootPath: '/media/manga/Berserk',
      monitoring: 'all',
      granularity: 'chapter',
      qualityProfileId: 2,
      groupId: 3,
    });
  });

  it('ebook: no folder, monitoring or track-by fields', async () => {
    await renderWith(
      <DiscoverDetailSheet
        result={{ ...newManga, contentType: 'ebook', sourceId: 'OL1W', source: 'openlibrary' }}
        onClose={jest.fn()}
      />,
    );
    await fireEvent.press(screen.getByTestId('discover-add-options'));
    expect(screen.queryByTestId('discover-add-folder')).toBeNull();
    expect(screen.queryByTestId('discover-monitor-all')).toBeNull();
    expect(screen.queryByTestId('discover-track-volume')).toBeNull();
    expect(screen.getByTestId('discover-group-0')).toBeTruthy();
  });

  it('light novel: an invalid slug blocks Add, a valid one is sent', async () => {
    await renderWith(
      <DiscoverDetailSheet
        result={{ ...newManga, contentType: 'novel', sourceId: '7', title: 'Spice' }}
        onClose={jest.fn()}
      />,
      'android',
    );
    await fireEvent.press(screen.getByTestId('discover-add-options'));
    await fireEvent.changeText(screen.getByTestId('discover-nu-slug'), 'Spice Wolf');
    expect(screen.getByText('Lowercase letters, numbers and hyphens only.')).toBeTruthy();
    expect(screen.getByTestId('discover-detail-add').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('discover-nu-slug'), 'spice-and-wolf');
    await fireEvent.press(screen.getByTestId('discover-detail-add'));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted).toMatchObject({
      contentType: 'light_novel',
      novelUpdatesSlug: 'spice-and-wolf',
    });
  });

  it('a failed add stays open with the server reason and Try again', async () => {
    server.use(
      http.post(`${BASE}/api/series`, () =>
        HttpResponse.json(
          { error: 'invalid foreign key (likely qualityProfileId)' },
          { status: 400 },
        ),
      ),
    );
    const onClose = jest.fn();
    await renderWith(<DiscoverDetailSheet result={newManga} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('discover-detail-add'));
    await waitFor(() => expect(screen.getByTestId('discover-add-error')).toBeTruthy());
    // Inline in the sheet (the add hook's toast, shown over the sheet, says it too).
    expect(
      within(screen.getByTestId('discover-add-error')).getByText(
        'That quality profile no longer exists. Pick another in Add options.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
