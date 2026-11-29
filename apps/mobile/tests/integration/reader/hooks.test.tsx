import { renderHook, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import {
  useReaderManifest,
  manifestDueForRefresh,
  READER_MANIFEST_REFRESH_MS,
  type CachedReaderManifest,
} from '@/api/hooks/useReaderManifest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { flushQueuedProgress, useReadingProgress } from '@/api/hooks/useReadingProgress';
import { enqueueProgress, loadQueue } from '@/features/reader/lib/offline-queue';
import { useContinueReading } from '@/api/hooks/useContinueReading';
import { server } from '../../mocks/server';
import { useConnectivity } from '@/state/connectivityStore';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
      userId: 1,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const BASE = 'https://srv';
// Recent: queued writes older than 30 days are expired.
const RECENT = Date.now() - 60_000;

// useReadingProgress fires best-effort, fire-and-forget PUTs (sendNow) that are
// intentionally detached from the component lifecycle. Under RNTL v14's async
// render/cleanup, a PUT promise still settling when the test ends bleeds into
// the next test's renderHook act scope and leaves the freshly mounted hook's
// `result.current` unpopulated. Drain pending microtasks inside act after each
// test so every renderHook starts from a quiescent React state.
afterEach(async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
});

// gcTime Infinity: no cache-GC timer outlives a test and holds Jest open.
function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
  };
}

const MANIFEST = {
  readableKey: 'page:file:42',
  contentType: 'manga',
  reader: 'comics',
  format: 'cbz',
  title: 'Vinland Saga Vol. 1',
  author: 'Makoto Yukimura',
  seriesId: 7,
  volumeId: 3,
  coverUrl: 'https://srv/cover.jpg',
  volumeLabel: 'Vol. 1',
  pageCount: 200,
  progress: {
    readableKey: 'page:file:42',
    position: 0.25,
    locator: { page: 50 },
    finished: false,
    restartedFromFinish: false,
  },
};

describe('useReaderManifest', () => {
  it('fetches and parses a manifest by fileId', async () => {
    server.use(
      http.get(`${BASE}/api/reader/manifest`, ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get('fileId')).toBe('42');
        return HttpResponse.json(MANIFEST);
      }),
    );
    const { result } = await renderHook(() => useReaderManifest({ fileId: 42 }), {
      wrapper: makeWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.readableKey).toBe('page:file:42');
    expect(result.current.data?.reader).toBe('comics');
    expect(result.current.data?.progress.position).toBe(0.25);
  });

  it('fetches by volumeId', async () => {
    server.use(
      http.get(`${BASE}/api/reader/manifest`, ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get('volumeId')).toBe('9');
        return HttpResponse.json({
          ...MANIFEST,
          readableKey: 'audio:vol:9',
          reader: 'audio',
          format: 'audio',
        });
      }),
    );
    const { result } = await renderHook(() => useReaderManifest({ volumeId: 9 }), {
      wrapper: makeWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.readableKey).toBe('audio:vol:9');
  });

  it('does not refetch when the app returns to the foreground (no reader reload)', async () => {
    let calls = 0;
    server.use(
      http.get(`${BASE}/api/reader/manifest`, () => {
        calls += 1;
        return HttpResponse.json({ ...MANIFEST, epubResourceToken: `tok-${calls}` });
      }),
    );
    const { result } = await renderHook(() => useReaderManifest({ fileId: 42 }), {
      wrapper: makeWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toBe(1);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(calls).toBe(1);
    expect(result.current.data?.epubResourceToken).toBe('tok-1');
    focusManager.setFocused(undefined);
  });

  // Every progress save mirrors the position into the cached manifest
  // (useReadingProgress -> setQueriesData), which resets dataUpdatedAt and
  // re-arms query-core's interval timer. The refresh must still fire on the
  // schedule set by when the manifest was FETCHED, or the resource token
  // expires mid-read.
  it('refetches on schedule while progress is written into the cache every few seconds', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    let calls = 0;
    server.use(
      http.get(`${BASE}/api/reader/manifest`, () => {
        calls += 1;
        return HttpResponse.json({ ...MANIFEST, epubResourceToken: `tok-${calls}` });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    focusManager.setFocused(true);
    try {
      const { result } = await renderHook(() => useReaderManifest({ fileId: 42 }), { wrapper });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(calls).toBe(1);
      const fetchedAt = result.current.data!.fetchedAt;

      const step = 5_000;
      let elapsed = 0;
      let position = 0.25;
      while (calls === 1 && elapsed < READER_MANIFEST_REFRESH_MS + 60_000) {
        await act(async () => {
          jest.advanceTimersByTime(step);
        });
        elapsed += step;
        position = Math.min(0.99, position + 0.0001);
        // The same write useReadingProgress makes after each save.
        qc.setQueriesData<typeof MANIFEST>({ queryKey: ['reader-manifest'] }, (old) =>
          old === undefined ? old : { ...old, progress: { ...old.progress, position } },
        );
      }
      await waitFor(() => expect(result.current.data?.epubResourceToken).toBe('tok-2'));
      expect(calls).toBe(2);
      // Fired on schedule (not early, and not late by more than a few steps).
      expect(elapsed).toBeGreaterThanOrEqual(READER_MANIFEST_REFRESH_MS - step);
      expect(elapsed).toBeLessThanOrEqual(READER_MANIFEST_REFRESH_MS + 2 * step);
      expect(typeof fetchedAt).toBe('number');
      expect(result.current.data!.fetchedAt).toBeGreaterThan(fetchedAt!);
    } finally {
      focusManager.setFocused(undefined);
      jest.useRealTimers();
    }
  });

  // Regression: once overdue the retry delay was a flat minute from "now",
  // and every progress save re-arms the interval timer, so with a save every
  // few seconds the retry never fired while reading.
  it('retries a failed refresh a minute later while progress keeps writing', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    let calls = 0;
    const callTimes: number[] = [];
    server.use(
      http.get(`${BASE}/api/reader/manifest`, () => {
        calls += 1;
        callTimes.push(Date.now());
        // The scheduled refresh (2nd request) fails; the retry succeeds.
        if (calls === 2) return HttpResponse.json({ error: 'boom' }, { status: 500 });
        return HttpResponse.json({ ...MANIFEST, epubResourceToken: `tok-${calls}` });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    focusManager.setFocused(true);
    try {
      const { result } = await renderHook(() => useReaderManifest({ fileId: 42 }), { wrapper });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(calls).toBe(1);

      const step = 5_000;
      let elapsed = 0;
      let position = 0.25;
      while (calls < 3 && elapsed < READER_MANIFEST_REFRESH_MS + 10 * 60_000) {
        await act(async () => {
          jest.advanceTimersByTime(step);
        });
        elapsed += step;
        position = Math.min(0.99, position + 0.0001);
        qc.setQueriesData<typeof MANIFEST>({ queryKey: ['reader-manifest'] }, (old) =>
          old === undefined ? old : { ...old, progress: { ...old.progress, position } },
        );
      }
      expect(calls).toBe(3);
      // The retry came about a minute after the failed refresh.
      const gap = callTimes[2]! - callTimes[1]!;
      expect(gap).toBeGreaterThanOrEqual(60_000 - step);
      expect(gap).toBeLessThanOrEqual(60_000 + 2 * step);
      await waitFor(() =>
        expect(
          qc.getQueryData<CachedReaderManifest>(['reader-manifest', { fileId: 42 }])
            ?.epubResourceToken,
        ).toBe('tok-3'),
      );
    } finally {
      focusManager.setFocused(undefined);
      jest.useRealTimers();
    }
  });

  it('refetches on foreground once the token is due even though progress kept the cache fresh', async () => {
    let calls = 0;
    server.use(
      http.get(`${BASE}/api/reader/manifest`, () => {
        calls += 1;
        return HttpResponse.json({ ...MANIFEST, epubResourceToken: `tok-${calls}` });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    try {
      // Read `data` during render so the observer tracks it (RNTL's
      // result.current isn't the tracking proxy) and re-renders on refetch.
      const { result } = await renderHook(
        () => {
          const q = useReaderManifest({ fileId: 42 });
          void q.data;
          void q.isSuccess;
          return q;
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      // A progress write lands just before the app returns to the foreground,
      // on a manifest fetched longer ago than the refresh window (its token is
      // due). The write resets dataUpdatedAt, so the cache looks fresh.
      focusManager.setFocused(false);
      qc.setQueriesData<CachedReaderManifest>({ queryKey: ['reader-manifest'] }, (old) =>
        old === undefined
          ? old
          : {
              ...old,
              fetchedAt: Date.now() - READER_MANIFEST_REFRESH_MS - 1_000,
              progress: { ...old.progress, position: 0.5 },
            },
      );
      expect(calls).toBe(1);
      await act(async () => {
        focusManager.setFocused(true);
      });
      await waitFor(() => expect(result.current.data?.epubResourceToken).toBe('tok-2'));
      expect(calls).toBe(2);
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('refreshes only once the scoped resource token is due (well inside its 1 h life)', () => {
    const now = 10_000_000;
    expect(READER_MANIFEST_REFRESH_MS).toBeLessThan(60 * 60 * 1000);
    expect(manifestDueForRefresh(now - 60_000, now)).toBe(false);
    expect(manifestDueForRefresh(now - READER_MANIFEST_REFRESH_MS - 1, now)).toBe(true);
    // Never fetched: nothing to refresh.
    expect(manifestDueForRefresh(0, now)).toBe(false);
  });
});

describe('useReadingProgress', () => {
  it('seeds nothing then issues a PUT with the server body when commit fires', async () => {
    let putBody: Record<string, unknown> | null = null;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request, params }) => {
        // MSW decodes path params, so this is the original (pre-encode) key.
        // Assert the encoded form against the raw URL instead.
        expect(new URL(request.url).pathname).toBe(
          `/api/reader/progress/${encodeURIComponent('page:file:42')}`,
        );
        expect(params.key).toBe('page:file:42');
        putBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          readableKey: 'page:file:42',
          position: putBody.position,
          locator: putBody.locator,
          finished: false,
        });
      }),
    );

    const { result } = await renderHook(
      () =>
        useReadingProgress('page:file:42', {
          seriesId: 7,
          volumeId: 3,
          contentType: 'manga',
          // Fire immediately so the test doesn't wait on the 800ms debounce.
          debounceMs: 0,
        }),
      { wrapper: makeWrapper() },
    );

    // AuthProvider loads creds asynchronously; let it settle to 'authenticated'
    // before committing so the mutation has a token.
    await act(async () => {
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current).not.toBeNull());
    // commit is fire-and-forget (no synchronous React state change), so it needs
    // no act() wrapper — wrapping it in a sync act() trips React 19's
    // "act without await" warning.
    result.current.commit(0.5, { page: 100 });

    await waitFor(() => expect(putBody).not.toBeNull());
    // DS11f added deviceId + deviceName to the progress PUT body.
    // deviceId is resolved async from AsyncStorage; the in-memory jest mock
    // generates a fresh UUID so we can't assert the exact value — assert the
    // shape instead. deviceName is Platform.OS-derived ('your iPhone' on ios).
    expect(putBody).toEqual(
      expect.objectContaining({
        position: 0.5,
        locator: { page: 100 },
        seriesId: 7,
        volumeId: 3,
        libraryFileId: 42,
        contentType: 'manga',
        deviceName: expect.any(String),
      }),
    );
    // deviceId is a UUID string or null (empty → null in the hook)
    const body = putBody!;
    const deviceId = body['deviceId'];
    expect(deviceId === null || typeof deviceId === 'string').toBe(true);
  });

  it('sends a finished read (>=0.999) immediately, bypassing the debounce', async () => {
    let putBody: Record<string, unknown> | null = null;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
        putBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          readableKey: 'page:file:42',
          position: putBody.position,
          locator: putBody.locator,
          finished: true,
        });
      }),
    );
    const { result } = await renderHook(
      () =>
        useReadingProgress('page:file:42', {
          seriesId: 7,
          volumeId: 3,
          contentType: 'manga',
          // Huge debounce: only an immediate (finished) send could fire this.
          debounceMs: 100_000,
        }),
      { wrapper: makeWrapper() },
    );
    await act(async () => {
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current).not.toBeNull());
    result.current.commit(1, { page: 199 });

    await waitFor(() => expect(putBody).not.toBeNull());
    expect(putBody!.position).toBe(1);
    // Live writes carry no stamp: they always apply, whatever the phone's clock.
    expect(putBody).not.toHaveProperty('clientUpdatedAt');
  });

  it('flush() sends the latest pending position immediately (exit while debouncing)', async () => {
    let putBody: Record<string, unknown> | null = null;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
        putBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          readableKey: 'page:file:42',
          position: putBody.position,
          locator: putBody.locator,
          finished: false,
        });
      }),
    );
    const { result } = await renderHook(
      () =>
        useReadingProgress('page:file:42', {
          seriesId: 7,
          volumeId: 3,
          contentType: 'manga',
          debounceMs: 100_000,
        }),
      { wrapper: makeWrapper() },
    );
    await act(async () => {
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current).not.toBeNull());
    result.current.commit(0.6, { page: 120 });
    // Debounced 100s out — nothing sent yet.
    expect(putBody).toBeNull();

    result.current.flush();
    await waitFor(() => expect(putBody).not.toBeNull());
    expect(putBody!.position).toBe(0.6);
  });

  // Reopening a volume renders the CACHED manifest first (then refetches in the
  // background), and the reader picks its starting page from that cached
  // progress at mount. Without updating the cache, backing out and reopening
  // quickly resumed at the stale page even though the PUT had gone out.
  it.each([
    ['the debounce fires', false],
    ['the reader unmounts (flush)', true],
  ])(
    'writes the committed position into the cached manifest when %s',
    async (_label, viaUnmount) => {
      server.use(
        http.put(`${BASE}/api/reader/progress/:key`, () => HttpResponse.json({ ok: true })),
      );
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      });
      // A second cached manifest for a different readable must be left alone.
      const other = {
        ...MANIFEST,
        readableKey: 'page:file:99',
        progress: { ...MANIFEST.progress, readableKey: 'page:file:99' },
      };
      qc.setQueryData(['reader-manifest', { fileId: 42 }], MANIFEST);
      qc.setQueryData(['reader-manifest', { fileId: 99 }], other);
      const wrapper = ({ children }: { children: ReactNode }) => (
        <AuthProvider>
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        </AuthProvider>
      );

      const { result, unmount } = await renderHook(
        () =>
          useReadingProgress('page:file:42', {
            seriesId: 7,
            volumeId: 3,
            contentType: 'manga',
            debounceMs: viaUnmount ? 60_000 : 0,
          }),
        { wrapper },
      );
      await act(async () => {
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.commit(0.75, { page: 150 });
      if (viaUnmount) await unmount();

      await waitFor(() =>
        expect(
          qc.getQueryData<typeof MANIFEST>(['reader-manifest', { fileId: 42 }])?.progress,
        ).toEqual(expect.objectContaining({ position: 0.75, locator: { page: 150 } })),
      );
      expect(
        qc.getQueryData<typeof MANIFEST>(['reader-manifest', { fileId: 99 }])?.progress.position,
      ).toBe(0.25);
    },
  );
});

describe('useReadingProgress finishing', () => {
  // The server answers a finished readable with position 0 + restartedFromFinish
  // ("Read again" starts over). The cached manifest must mirror that, or a
  // reopen right after finishing renders the cache and lands on the last page.
  it('caches a finished read as a restart from the beginning', async () => {
    server.use(http.put(`${BASE}/api/reader/progress/:key`, () => HttpResponse.json({ ok: true })));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryData(['reader-manifest', { fileId: 42 }], MANIFEST);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    const { result } = await renderHook(
      () => useReadingProgress('page:file:42', { seriesId: 7, volumeId: 3, contentType: 'manga' }),
      { wrapper },
    );
    await act(async () => {
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    result.current.commit(1, { page: 200 });
    await waitFor(() =>
      expect(
        qc.getQueryData<typeof MANIFEST>(['reader-manifest', { fileId: 42 }])?.progress,
      ).toEqual({
        readableKey: 'page:file:42',
        position: 0,
        locator: null,
        finished: true,
        restartedFromFinish: true,
      }),
    );
  });
});

describe('useReadingProgress offline queue', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  async function mountProgress() {
    const { result } = await renderHook(
      () => useReadingProgress('page:file:42', { seriesId: 7, volumeId: 3, contentType: 'manga' }),
      { wrapper: makeWrapper() },
    );
    await act(async () => {
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    return result;
  }

  it('persists a write before sending it, so killing the app mid-save loses nothing', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let calls = 0;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async () => {
        calls += 1;
        await held;
        return HttpResponse.json({ ok: true });
      }),
    );
    const result = await mountProgress();
    result.current.commit(1, { page: 200 });
    await waitFor(() => expect(calls).toBe(1));
    // In flight: already on disk.
    expect(await loadQueue()).toEqual([
      expect.objectContaining({
        readableKey: 'page:file:42',
        body: expect.objectContaining({ position: 1 }),
      }),
    ]);
    release();
    await waitFor(async () => expect(await loadQueue()).toEqual([]));
  });

  it('skips the request when known offline and keeps the write queued', async () => {
    let calls = 0;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, () => {
        calls += 1;
        return HttpResponse.json({ ok: true });
      }),
    );
    const result = await mountProgress();
    useConnectivity.setState({ serverReachable: false });
    result.current.commit(1, { page: 200 });
    await waitFor(() => expect(result.current.syncState).toBe('failed'));
    expect(calls).toBe(0);
    expect(await loadQueue()).toHaveLength(1);
  });

  it('queues a write that cannot reach the server, finish included', async () => {
    server.use(http.put(`${BASE}/api/reader/progress/:key`, () => HttpResponse.error()));
    const result = await mountProgress();
    result.current.commit(1, { page: 200 });
    await waitFor(async () => expect(await loadQueue()).toHaveLength(1));
    const [entry] = await loadQueue();
    expect(entry).toMatchObject({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: { position: 1, locator: { page: 200 }, seriesId: 7, volumeId: 3, libraryFileId: 42 },
    });
    await waitFor(() => expect(result.current.syncState).toBe('failed'));
  });

  it('does not queue a write the server rejects for good (404)', async () => {
    let calls = 0;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, () => {
        calls += 1;
        return HttpResponse.json({ error: 'gone' }, { status: 404 });
      }),
    );
    const result = await mountProgress();
    result.current.commit(1, { page: 200 });
    await waitFor(() => expect(result.current.syncState).toBe('failed'));
    expect(calls).toBe(1);
    expect(await loadQueue()).toEqual([]);
  });

  it('a write that reaches the server drops the stale queued one for that readable', async () => {
    server.use(http.put(`${BASE}/api/reader/progress/:key`, () => HttpResponse.json({ ok: true })));
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: {
        position: 0.1,
        locator: { page: 20 },
        seriesId: 7,
        volumeId: 3,
        libraryFileId: 42,
        contentType: 'manga',
      },
      at: RECENT,
    });
    const result = await mountProgress();
    result.current.commit(1, { page: 200 });
    await waitFor(async () => expect(await loadQueue()).toEqual([]));
  });

  it('a replay resends without the stamp when an older server rejects it', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
        const b = (await request.json()) as Record<string, unknown>;
        bodies.push(b);
        return 'clientUpdatedAt' in b
          ? HttpResponse.json({ error: 'invalid payload' }, { status: 400 })
          : HttpResponse.json({ ok: true });
      }),
    );
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: {
        position: 1,
        locator: { page: 200 },
        seriesId: 7,
        volumeId: 3,
        libraryFileId: 42,
        contentType: 'manga',
      },
      at: RECENT,
    });
    await flushQueuedProgress(
      {
        serverUrl: BASE,
        token: 't',
        refreshToken: 'r',
        expiresAt: '2026-08-25T00:00:00Z',
        certFingerprint: null,
      },
      { userId: 1 },
    );
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toHaveProperty('clientUpdatedAt', RECENT);
    expect(bodies[1]).not.toHaveProperty('clientUpdatedAt');
    expect(bodies[1]).toMatchObject({ position: 1 });
    expect(await loadQueue()).toEqual([]);
  });

  it('flushQueuedProgress replays the queued writes to the server', async () => {
    const puts: Array<{ key: string; position: unknown; at: unknown }> = [];
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request, params }) => {
        const b = (await request.json()) as { position: number; clientUpdatedAt: number };
        puts.push({ key: String(params.key), position: b.position, at: b.clientUpdatedAt });
        return HttpResponse.json({ ok: true });
      }),
    );
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: {
        position: 0.6,
        locator: { page: 120 },
        seriesId: 7,
        volumeId: 3,
        libraryFileId: 42,
        contentType: 'manga',
      },
      at: RECENT,
    });
    const creds = {
      serverUrl: BASE,
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    };
    // Another account signed in on this phone: its queue is not ours to send.
    expect(await flushQueuedProgress(creds, { userId: 2 })).toEqual({ flushed: 0, remaining: 1 });
    expect(puts).toEqual([]);
    const res = await flushQueuedProgress(creds, { userId: 1 });
    expect(res).toEqual({ flushed: 1, remaining: 0 });
    // A replayed write carries when it was made, not when it was sent.
    expect(puts).toEqual([{ key: 'page:file:42', position: 0.6, at: RECENT }]);
    expect(await loadQueue()).toEqual([]);
  });
});

describe('flushQueuedProgress against the stale rule', () => {
  // A server-like stub: the row records server time on every applied save and
  // ignores a replay stamped before it (like the real route), never "always ok".
  let row: { position: number; updatedAt: number } | null;
  let clock: number;
  let sent: Array<{ position: number; stamped: boolean }>;
  const creds = {
    serverUrl: BASE,
    token: 't',
    refreshToken: 'r',
    expiresAt: '2026-08-25T00:00:00Z',
    certFingerprint: null,
  };
  const body = (position: number) => ({
    position,
    locator: { page: Math.round(position * 100) },
    seriesId: 7,
    volumeId: 3,
    libraryFileId: 42,
    contentType: 'manga' as const,
  });

  beforeEach(async () => {
    await AsyncStorage.clear();
    row = null;
    sent = [];
    clock = Date.now();
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
        const b = (await request.json()) as { position: number; clientUpdatedAt?: number };
        clock += 1_000; // the server's clock moves on with every request
        sent.push({ position: b.position, stamped: b.clientUpdatedAt !== undefined });
        if (b.clientUpdatedAt !== undefined && row && b.clientUpdatedAt < row.updatedAt) {
          return HttpResponse.json({ position: row.position, stale: true });
        }
        row = { position: b.position, updatedAt: clock };
        return HttpResponse.json({ position: b.position });
      }),
    );
  });

  it("a kept finish then this device's reread both land: the reread is not stale", async () => {
    const t1 = Date.now() - 20_000;
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: body(1),
      at: t1,
    });
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: body(0.05),
      at: t1 + 5_000,
    });
    expect(await loadQueue()).toHaveLength(2); // finish kept ahead of the reread
    await flushQueuedProgress(creds, { userId: 1 });
    expect(row?.position).toBe(0.05);
    expect(await loadQueue()).toEqual([]);
  });

  it('when the first replay is stale (newer elsewhere), the rest stay stamped and lose too', async () => {
    row = { position: 0.9, updatedAt: Date.now() }; // another device, just now
    const t1 = Date.now() - 20_000;
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: body(1),
      at: t1,
    });
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: body(0.05),
      at: t1 + 5_000,
    });
    await flushQueuedProgress(creds, { userId: 1 });
    expect(row?.position).toBe(0.9);
  });

  it('an untagged and a tagged write of one readable replay in time order as one device', async () => {
    const t1 = Date.now() - 20_000;
    await enqueueProgress({
      serverUrl: BASE,
      userId: 1,
      readableKey: 'page:file:42',
      body: body(0.6),
      at: t1 + 5_000,
    });
    await enqueueProgress({
      serverUrl: BASE,
      userId: null,
      readableKey: 'page:file:42',
      body: body(0.3),
      at: t1,
    });
    await flushQueuedProgress(creds, { userId: 1 });
    // Oldest first; once it applied, the later one is this device's own.
    expect(sent).toEqual([
      { position: 0.3, stamped: true },
      { position: 0.6, stamped: false },
    ]);
    expect(row?.position).toBe(0.6);
  });
});

describe('useContinueReading', () => {
  it('fetches the continue-reading items', async () => {
    server.use(
      http.get(`${BASE}/api/reader/progress`, () =>
        HttpResponse.json({
          items: [
            {
              id: 1,
              userId: 1,
              readableKey: 'page:file:42',
              seriesId: 7,
              volumeId: 3,
              libraryFileId: 42,
              contentType: 'manga',
              position: 0.25,
              locatorJson: '{"page":50}',
              finished: false,
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
              title: 'Vinland Saga',
              coverUrl: 'https://srv/c.jpg',
            },
          ],
        }),
      ),
    );
    const { result } = await renderHook(() => useContinueReading(), {
      wrapper: makeWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items).toHaveLength(1);
    expect(result.current.data?.items[0]?.readableKey).toBe('page:file:42');
    expect(result.current.data?.items[0]?.title).toBe('Vinland Saga');
  });
});

// MP6-3: a pending position belongs to the sign-in it was made under: after
// an account switch it is dropped, never sent as the new account.
describe('useReadingProgress across an account switch', () => {
  it('drops a pending write when another account signed in before it was sent', async () => {
    const puts: string[] = [];
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, ({ request }) => {
        puts.push(request.headers.get('authorization') ?? '');
        return HttpResponse.json({ readableKey: 'page:file:42', position: 0.5, finished: false });
      }),
    );
    const { result } = await renderHook(
      () => ({
        auth: useAuth(),
        progress: useReadingProgress('page:file:42', {
          seriesId: 7,
          volumeId: 3,
          contentType: 'manga',
          debounceMs: 60_000,
        }),
      }),
      { wrapper: makeWrapper() },
    );
    await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
    result.current.progress.commit(0.5, { page: 100 });
    await act(async () => {
      await result.current.auth.signIn({
        serverUrl: BASE,
        token: 'tB',
        refreshToken: 'rB',
        expiresAt: '2999-01-01T00:00:00Z',
        certFingerprint: null,
      });
    });
    await act(async () => {
      result.current.progress.flush();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(puts).toEqual([]);
  });
});
