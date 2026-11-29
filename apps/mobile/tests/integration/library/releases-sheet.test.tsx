/**
 * Search releases sheet: stored rejected releases, live-search failures and
 * grab errors, against MSW routes shaped like the server's.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { ReleasesSheet } from '@/features/series/ReleasesSheet';
import { useGrabSeriesRelease, type ReleaseSource } from '@/api/hooks/useSeriesDetail';
import { useToasts } from '@/state/toastStore';
import { useConnectivity } from '@/state/connectivityStore';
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

const release = (over: Record<string, unknown>) => ({
  id: 9,
  title: 'Vinland Saga v23',
  targetKind: 'volume',
  targetLow: 23,
  targetHigh: 23,
  sizeBytes: 300_000_000,
  seeders: 12,
  publishedAt: '2026-05-25T20:00:00Z',
  score: 92,
  rejectedAt: null,
  rejectionReason: null,
  ownership: 'none',
  indexerName: 'Nyaa',
  indexerKind: 'torznab',
  suwayomiStale: false,
  ...over,
});

function useStored(rows: unknown[]) {
  server.use(
    http.get(`${BASE}/api/series/1/releases`, () => HttpResponse.json({ releases: rows })),
  );
}

async function mount(extra: { onViewDownloads?: () => void } = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReleasesSheet
            open
            onClose={() => {}}
            seriesId={1}
            contentType="manga"
            title="Vinland Saga"
            focus="Vol. 23"
            query="Vinland Saga"
            {...extra}
          />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const lastToast = () => useToasts.getState().toasts.at(-1)?.message;

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('shows a stored rejected release as Rejected, under Matches only, with Grab anyway', async () => {
  useStored([
    release({ id: 9, rejectedAt: '2026-05-26T00:00:00Z', rejectionReason: 'stalled 2 times' }),
  ]);
  await mount();
  await waitFor(() => expect(screen.getByTestId('release-9')).toBeTruthy());
  expect(screen.getByTestId('release-rejected-9')).toHaveTextContent('Rejected: stalled 2 times');
  expect(screen.queryByText(/Not a match/)).toBeNull();
  expect(screen.getByText('Grab anyway')).toBeTruthy();
  expect(screen.getByText(/published /)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-force-grab-9'));
  expect(screen.getByText('Sure? Grab')).toBeTruthy();
});

it.each([
  [502, 'No indexer answered'],
  [500, 'The search failed'],
  [404, 'This series no longer exists'],
])('a live search %s reads "%s"', async (status, copy) => {
  useStored([]);
  server.use(
    http.post(`${BASE}/api/search/interactive`, () =>
      HttpResponse.json({ error: 'x' }, { status }),
    ),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('releases-empty')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-search-indexers'));
  });
  await waitFor(() => expect(screen.getByTestId('releases-live-error')).toBeTruthy());
  expect(screen.getByText(copy)).toBeTruthy();
});

it('offline: Search indexers now sends nothing', async () => {
  useStored([]);
  let calls = 0;
  server.use(
    http.post(`${BASE}/api/search/interactive`, () => {
      calls += 1;
      return HttpResponse.json({ results: [], errors: [] });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('releases-empty')).toBeTruthy());
  await act(async () => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-search-indexers'));
  });
  expect(calls).toBe(0);
  expect(lastToast()).toBe('Unavailable offline');
});

it.each([
  [409, 'That release is already downloading or on disk.'],
  [503, 'The download client isn’t configured.'],
  [502, 'The download client didn’t accept it.'],
])('a %s grab error toasts "%s"', async (status, copy) => {
  useStored([release({ id: 9 })]);
  server.use(
    http.post(`${BASE}/api/releases/9/grab`, () => HttpResponse.json({ error: 'x' }, { status })),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-grab-9')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-grab-9'));
  });
  await waitFor(() => expect(lastToast()).toBe(copy));
  // The row is grabbable again.
  expect(screen.getByTestId('btn-grab-9')).toBeTruthy();
});

// A 409 `duplicate-grab` is the server's by-design answer for a torrent that
// already has a failed (or retired) download row; the body names it
// (`downloadId`). A plain grab offers Grab anyway (the server revives the
// release's own row); a forced grab that still conflicts means another
// release's row, so the way out is View download.
const failedRow = {
  id: 41,
  qbtHash: 'dead41',
  client: 'qbittorrent',
  clientRef: 'dead41',
  status: 'failed',
  addedAt: '2026-05-20T08:00:00Z',
  completedAt: null,
  importedAt: null,
  error: 'stalled',
  progress: 0.1,
  downloadSpeed: null,
  eta: null,
  seeds: null,
  sizeBytes: null,
  paused: false,
  release: { id: 9, title: 'Vinland Saga v23', indexerGuid: 'g-9' },
  series: { id: 1, title: 'Vinland Saga', contentType: 'manga' },
};

const dup = (status: string) => ({
  error: `torrent already tracked by download #41 (${status})`,
  code: 'duplicate-grab',
  downloadId: 41,
});

async function forceGrabRejected() {
  useStored([
    release({ id: 9, rejectedAt: '2026-05-26T00:00:00Z', rejectionReason: 'stalled 2 times' }),
  ]);
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-force-grab-9')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-force-grab-9'));
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-force-grab-9'));
  });
}

async function plainGrab() {
  useStored([release({ id: 9 })]);
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-grab-9')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-grab-9'));
  });
}

/** Record each grab body the server receives. */
function recordGrabs(reply: (n: number) => Response): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http.post(`${BASE}/api/releases/9/grab`, async ({ request }) => {
      bodies.push(await request.json().catch(() => null));
      return reply(bodies.length);
    }),
  );
  return bodies;
}

it('a plain grab sends no force', async () => {
  const plain = recordGrabs(() =>
    HttpResponse.json({ downloadId: 1, qbtHash: 'h', status: 'queued' }, { status: 201 }),
  );
  await plainGrab();
  await waitFor(() => expect(plain).toEqual([{}]));
});

it('the confirmed Grab anyway sends force: true', async () => {
  const forced = recordGrabs(() =>
    HttpResponse.json({ downloadId: 41, qbtHash: 'dead41', status: 'queued' }, { status: 201 }),
  );
  await forceGrabRejected();
  await waitFor(() => expect(forced).toEqual([{ force: true }]));
  await waitFor(() => expect(lastToast()).toBe('Vol. 23 is downloading'));
});

it('a live result carries force only when asked', async () => {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.post(`${BASE}/api/search/interactive/grab`, async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ downloadId: 2, qbtHash: 'h', status: 'queued' }, { status: 201 });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useGrabSeriesRelease(1), { wrapper });
  const live = {
    kind: 'live' as const,
    result: {
      item: {
        guid: 'g',
        title: 'Vinland Saga v23',
        link: 'magnet:?xt=urn:btih:abc',
        seeders: 1,
        leechers: 0,
        sizeBytes: 1,
        publishedAt: null,
        indexerId: 1,
      },
      parsed: {},
      matchResult: { matches: false, reason: 'x' },
    },
  } as unknown as ReleaseSource;
  await waitFor(() => expect(result.current).toBeTruthy());
  await act(async () => {
    await result.current.mutateAsync({ source: live, force: true });
  });
  await act(async () => {
    await result.current.mutateAsync({ source: live });
  });
  expect(bodies[0]!.force).toBe(true);
  expect('force' in bodies[1]!).toBe(false);
});

it('a plain duplicate-grab on a failed row offers Grab anyway, which re-sends with force', async () => {
  const bodies = recordGrabs((n) =>
    n === 1
      ? HttpResponse.json(dup('failed'), { status: 409 })
      : HttpResponse.json({ downloadId: 41, qbtHash: 'dead41', status: 'queued' }, { status: 201 }),
  );
  server.use(
    http.get(`${BASE}/api/downloads`, () => HttpResponse.json({ downloads: [failedRow] })),
  );
  await plainGrab();
  await waitFor(() => expect(lastToast()).toBe('This torrent already failed here'));
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.message).not.toMatch(/downloading/);
  expect(t.action?.label).toBe('Grab anyway');
  await act(async () => t.action!.onPress());
  await waitFor(() => expect(bodies).toEqual([{}, { force: true }]));
  await waitFor(() => expect(lastToast()).toBe('Vol. 23 is downloading'));
});

it('a plain duplicate-grab on a retired row says replaced and offers Grab anyway', async () => {
  recordGrabs(() => HttpResponse.json(dup('superseded'), { status: 409 }));
  server.use(
    http.get(`${BASE}/api/downloads`, () =>
      HttpResponse.json({ downloads: [{ ...failedRow, status: 'superseded' }] }),
    ),
  );
  await plainGrab();
  await waitFor(() =>
    expect(lastToast()).toBe('This torrent was already downloaded here and replaced'),
  );
  expect(useToasts.getState().toasts.at(-1)!.action?.label).toBe('Grab anyway');
});

// MA3-1: without the download row the sheet must not claim "replaced".
it('a duplicate-grab whose row lookup fails shows the server text, not "replaced"', async () => {
  recordGrabs(() => HttpResponse.json(dup('failed'), { status: 409 }));
  server.use(
    http.get(`${BASE}/api/downloads`, () => HttpResponse.json({ error: 'boom' }, { status: 500 })),
  );
  await plainGrab();
  await waitFor(() => expect(lastToast()).toBe('This torrent is already tracked here'));
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.sub).toMatch(/Torrent already tracked by download #41 \(failed\)/);
});

it('the row is found by downloadId, not by parsing the message', async () => {
  recordGrabs(() =>
    HttpResponse.json(
      { error: 'already tracked', code: 'duplicate-grab', downloadId: 41 },
      { status: 409 },
    ),
  );
  // Only the fields the sheet needs: the strict Downloads schema rejects it.
  server.use(
    http.get(`${BASE}/api/downloads`, () =>
      HttpResponse.json({ downloads: [{ id: 41, status: 'failed', qbtHash: 'dead41' }] }),
    ),
  );
  await plainGrab();
  await waitFor(() => expect(lastToast()).toBe('This torrent already failed here'));
});

it('a forced grab that still conflicts names another download and offers View download', async () => {
  const onView = jest.fn();
  recordGrabs(() => HttpResponse.json(dup('failed'), { status: 409 }));
  server.use(
    http.get(`${BASE}/api/downloads`, () => HttpResponse.json({ downloads: [failedRow] })),
  );
  useStored([
    release({ id: 9, rejectedAt: '2026-05-26T00:00:00Z', rejectionReason: 'stalled 2 times' }),
  ]);
  await mount({ onViewDownloads: onView });
  await waitFor(() => expect(screen.getByTestId('btn-force-grab-9')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-force-grab-9'));
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-force-grab-9'));
  });
  await waitFor(() => expect(lastToast()).toBe('Another download already has this torrent'));
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.action?.label).toBe('View download');
  await act(async () => t.action!.onPress());
  expect(onView).toHaveBeenCalledTimes(1);
});

it('an already-grabbed 409 with a downloadId offers View download', async () => {
  const onView = jest.fn();
  useStored([release({ id: 9 })]);
  server.use(
    http.post(`${BASE}/api/releases/9/grab`, () =>
      HttpResponse.json(
        { error: 'already grabbed', code: 'already-grabbed', downloadId: 7 },
        { status: 409 },
      ),
    ),
  );
  await mount({ onViewDownloads: onView });
  await waitFor(() => expect(screen.getByTestId('btn-grab-9')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-grab-9'));
  });
  await waitFor(() =>
    expect(lastToast()).toBe('That torrent is already downloading under another release.'),
  );
  const t = useToasts.getState().toasts.at(-1)!;
  expect(t.action?.label).toBe('View download');
  await act(async () => t.action!.onPress());
  expect(onView).toHaveBeenCalledTimes(1);
});

it('an already-grabbed 409 says another release is downloading it', async () => {
  useStored([release({ id: 9 })]);
  server.use(
    http.post(`${BASE}/api/releases/9/grab`, () =>
      HttpResponse.json(
        { error: 'torrent already grabbed under another release', code: 'already-grabbed' },
        { status: 409 },
      ),
    ),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-grab-9')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-grab-9'));
  });
  await waitFor(() =>
    expect(lastToast()).toBe('That torrent is already downloading under another release.'),
  );
});
