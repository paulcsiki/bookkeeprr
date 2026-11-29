import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LibraryScan from '@/screens/settings/LibraryScan';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';
import { useToasts } from '@/state/toastStore';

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

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      reset: jest.fn(),
      replace: jest.fn(),
      push: jest.fn(),
      pop: jest.fn(),
      setOptions: jest.fn(),
      setParams: jest.fn(),
      getParent: jest.fn(() => ({ navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn() })),
      addListener: jest.fn(() => () => undefined),
      removeListener: jest.fn(),
      isFocused: () => true,
    }),
    useRoute: () => ({ params: {}, key: 'mock-route', name: 'MockRoute' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useNavigationState: () => undefined,
    useIsFocused: () => true,
  };
});

const adminMe = () =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
  );

const profiles = () =>
  http.get('https://srv/api/quality-profiles', () =>
    HttpResponse.json([
      { id: 1, name: 'Any', isDefault: true },
      { id: 2, name: 'HD' },
    ]),
  );

const groups = () =>
  http.get('https://srv/api/library/groups', () =>
    HttpResponse.json({
      groups: [
        {
          id: 4,
          name: 'Book club',
          parentId: null,
          path: 'Book club',
          seriesCount: 2,
          subgroupCount: 0,
        },
      ],
    }),
  );

const cand = (title: string, source: string, sourceId: string) => ({
  sourceId,
  title,
  author: null,
  year: 2018,
  isbn: null,
  coverUrl: null,
  source,
});

const item = (title: string, contentType: string, extra: Record<string, unknown> = {}) => ({
  path: `/lib/${title}`,
  detectedTitle: title,
  contentType,
  files: [`/lib/${title}/a.cbz`, `/lib/${title}/b.cbz`],
  sizeBytes: 5 * 1024 * 1024,
  best: null,
  alternatives: [],
  existingSeries: null,
  ...extra,
});

const ITEMS = [
  item('Chainsaw Man', 'manga', { best: cand('Chainsaw Man', 'anilist', '105778') }),
  item('Monstress', 'comic', { alternatives: [cand('Monstress', 'comicvine', '70000')] }),
  item('Dune', 'ebook', {
    existingSeries: { seriesId: 9, title: 'Dune Saga', contentType: 'ebook', volume: 2 },
  }),
];

const scanBodies: unknown[] = [];
const scanHandler = (items: unknown[] = ITEMS) =>
  http.post('https://srv/api/library/import/scan', async ({ request }) => {
    const text = await request.text();
    scanBodies.push(text === '' ? null : JSON.parse(text));
    return HttpResponse.json({ items });
  });

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <LibraryScan />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function mount(items: unknown[] = ITEMS, me = adminMe()) {
  scanBodies.length = 0;
  server.use(me, profiles(), groups(), scanHandler(items));
  await act(async () => {
    await renderScreen();
  });
}

const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};
const type = async (id: string, value: string) => {
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId(id), value);
  });
};

describe('library import', () => {
  beforeEach(() => {
    useToasts.setState({ toasts: [] });
  });

  it('scans the library folders on open and lists every item with its match', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-row-Chainsaw Man')).toBeTruthy());
    expect(scanBodies[0]).toEqual({});
    expect(screen.getByTestId('import-row-Monstress')).toBeTruthy();
    expect(screen.getByTestId('import-existing-Dune')).toHaveTextContent(/Add to Dune Saga/);
    expect(screen.getByTestId('import-match-btn-Chainsaw Man')).toHaveTextContent(/Chainsaw Man/);
    expect(screen.getByTestId('import-match-btn-Monstress')).toHaveTextContent(
      'No match - tap to search',
    );
    expect(screen.getByTestId('import-run')).toHaveTextContent('Import 2 items');
    expect(screen.getByTestId('import-blocked-Monstress')).toHaveTextContent(
      'Pick a ComicVine or AniList match',
    );
  });

  it('a typed folder rescans that folder', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-folder')).toBeTruthy());
    await type('import-folder', '/downloads/old');
    await press('import-scan');
    await waitFor(() => expect(scanBodies).toHaveLength(2));
    expect(scanBodies[1]).toEqual({ path: '/downloads/old' });
  });

  it('a relative folder blocks the scan', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-folder')).toBeTruthy());
    await type('import-folder', 'media');
    expect(screen.getByText('Must be an absolute path.')).toBeTruthy();
    expect(screen.getByTestId('import-scan').props.accessibilityState.disabled).toBe(true);
  });

  it('imports the checked rows with group, mirror, scan root, monitor and quality', async () => {
    let body: { rows: Record<string, unknown>[] } | null = null;
    await mount();
    server.use(
      http.post('https://srv/api/library/import', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({
          imported: 4,
          seriesIds: [1, 2],
          skipped: [{ path: '/lib/Monstress', reason: 'a comic needs a match' }],
        });
      }),
    );
    await waitFor(() => expect(screen.getByTestId('import-row-Chainsaw Man')).toBeTruthy());
    await type('import-folder', '/lib');
    await press('import-scan');
    await waitFor(() => expect(scanBodies).toHaveLength(2));
    await press('import-target');
    await waitFor(() => expect(screen.getByTestId('import-target-sheet-4')).toBeTruthy());
    await press('import-target-sheet-4');
    await press('import-mirror');
    // Chainsaw Man: unmonitored, HD profile.
    await press('import-monitor-Chainsaw Man');
    await press('import-quality-Chainsaw Man');
    await press('import-quality-sheet-2');
    await press('import-run');

    await waitFor(() => expect(body).not.toBeNull());
    const rows = body!.rows;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      item: { path: '/lib/Chainsaw Man', contentType: 'manga' },
      match: { source: 'anilist', sourceId: '105778' },
      existingSeries: null,
      monitor: false,
      qualityProfileId: 2,
      groupId: 4,
      structure: 'mirror',
      scanRoot: '/lib',
    });
    expect(rows[1]).toMatchObject({
      item: { path: '/lib/Dune' },
      match: null,
      existingSeries: { seriesId: 9, volume: 2 },
      monitor: true,
      qualityProfileId: 1,
    });
    await waitFor(() => {
      const t = useToasts.getState().toasts;
      expect(t.some((x) => x.message === 'Imported 4 files across 2 series')).toBe(true);
      expect(
        t.some((x) => x.message === '1 item skipped' && /a comic needs a match/.test(x.sub ?? '')),
      ).toBe(true);
    });
    // The list reloads after an import.
    await waitFor(() => expect(scanBodies).toHaveLength(3));
  });

  it('picking a search result makes a blocked row importable', async () => {
    server.use(
      http.get('https://srv/api/discover/search', ({ request }) => {
        const u = new URL(request.url);
        expect(u.searchParams.get('contentType')).toBe('comic');
        return HttpResponse.json({
          results: [
            {
              sourceId: 'x1',
              title: 'Monstress Deluxe',
              source: 'comicvine',
              contentType: 'comic',
            },
            { sourceId: 'm1', title: 'Other', source: 'mangadex', contentType: 'comic' },
          ],
          tookMs: 3,
        });
      }),
    );
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-match-btn-Monstress')).toBeTruthy());
    await press('import-match-btn-Monstress');
    await type('import-match-search', 'Monstress Deluxe');
    await waitFor(() => expect(screen.getByTestId('import-match-comicvine-x1')).toBeTruthy());
    // Sources the import cannot adopt (mangadex) are filtered out.
    expect(screen.queryByTestId('import-match-mangadex-m1')).toBeNull();
    await press('import-match-comicvine-x1');
    await waitFor(() =>
      expect(screen.getByTestId('import-match-btn-Monstress')).toHaveTextContent(
        /Monstress Deluxe/,
      ),
    );
    expect(screen.getByTestId('import-run')).toHaveTextContent('Import 3 items');
  });

  it('bulk content type changes every checked row', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-bulk-type')).toBeTruthy());
    await press('import-bulk-type');
    await press('import-type-sheet-comic');
    expect(screen.getByTestId('import-type-Chainsaw Man')).toHaveTextContent('Comic');
    expect(screen.getByTestId('import-type-Dune')).toHaveTextContent('Comic');
  });

  it('unchecking rows lowers the import count', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-select-all')).toBeTruthy());
    await press('import-select-all');
    expect(screen.queryByTestId('import-run')).toBeNull();
    await press('import-check-Dune');
    expect(screen.getByTestId('import-run')).toHaveTextContent('Import 1 item');
  });

  it('says so when nothing is found', async () => {
    await mount([]);
    await waitFor(() => expect(screen.getByTestId('import-empty')).toBeTruthy());
    expect(screen.getByText('No untracked files were found in the library folders.')).toBeTruthy();
  });

  it('shows a scan error', async () => {
    server.use(
      adminMe(),
      profiles(),
      groups(),
      http.post('https://srv/api/library/import/scan', () =>
        HttpResponse.json({ error: 'path is not a readable folder' }, { status: 400 }),
      ),
    );
    await act(async () => {
      await renderScreen();
    });
    await waitFor(() => expect(screen.getByTestId('import-error')).toBeTruthy());
  });

  it('a member sees the administrator note and never scans', async () => {
    const memberMe = http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'user' }),
    );
    await mount(ITEMS, memberMe);
    await waitFor(() => expect(screen.getByTestId('scan-readonly-note')).toBeTruthy());
    expect(screen.queryByTestId('import-flow')).toBeNull();
    expect(scanBodies).toHaveLength(0);
  });

  it('renders the rows through the virtualized list', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('import-list')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('import-row-Chainsaw Man')).toBeTruthy());
  });

  it('blocks import and offers Retry when quality profiles cannot load', async () => {
    let calls = 0;
    scanBodies.length = 0;
    server.use(
      adminMe(),
      groups(),
      scanHandler(),
      http.get('https://srv/api/quality-profiles', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ error: 'boom' }, { status: 500 })
          : HttpResponse.json([{ id: 5, name: 'Any', isDefault: true }]);
      }),
    );
    await act(async () => {
      await renderScreen();
    });
    await waitFor(() => expect(screen.getByTestId('import-profiles-error')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('import-row-Chainsaw Man')).toBeTruthy());
    expect(screen.getByTestId('import-run').props.accessibilityState.disabled).toBe(true);
    await press('import-profiles-retry');
    await waitFor(() => expect(screen.queryByTestId('import-profiles-error')).toBeNull());
    expect(screen.getByTestId('import-run').props.accessibilityState.disabled).toBeFalsy();
  });
});
