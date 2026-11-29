import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import SuwayomiLinks from '@/screens/settings/SuwayomiLinks';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { MOCK_CREDS, mountSettingsScreen } from './helpers/mount';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue(jest.requireActual('./helpers/mount').MOCK_CREDS),
    save: jest.fn(),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack, navigate: jest.fn() }),
}));

const me = (role: 'admin' | 'user' = 'admin') =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'a@b.co', email: null, displayName: null, role }),
  );

const row = (seriesId: number, over: Record<string, unknown> = {}) => ({
  id: seriesId,
  seriesId,
  sourceId: '1',
  sourceName: 'MangaDex',
  mangaId: 100 + seriesId,
  mangaTitle: `Match ${seriesId}`,
  chapterCount: 182,
  status: 'proposed',
  score: 0.97,
  brokenReason: null,
  lastCheckedAt: null,
  series: {
    id: seriesId,
    title: `Series ${seriesId}`,
    contentType: 'manga',
    granularity: 'chapter',
    coverUrl: null,
  },
  needsGranularityChoice: false,
  matchReason: 'Title and author match',
  ...over,
});

const SETTINGS = {
  enabled: true,
  baseUrl: 'http://suwayomi:4567',
  authMode: 'none',
  username: '',
  password: '',
  preferredSources: [{ id: '1', name: 'MangaDex' }],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

type Lists = {
  proposed?: unknown[];
  broken?: unknown[];
  confirmed?: unknown[];
  unlinked?: unknown[];
  settings?: object;
};
const calls: { path: string; body?: unknown }[] = [];

function serve(l: Lists = {}) {
  calls.length = 0;
  const rec = (path: string, body?: unknown) => calls.push({ path, body });
  server.use(
    http.get('https://srv/api/settings/suwayomi', () =>
      HttpResponse.json({ ...SETTINGS, ...l.settings }),
    ),
    http.get('https://srv/api/settings/suwayomi/sources', () =>
      HttpResponse.json({
        sources: [
          { id: '1', displayName: 'MangaDex', lang: 'en', isNsfw: false },
          { id: '2', displayName: 'Comick', lang: 'en', isNsfw: false },
        ],
      }),
    ),
    http.get('https://srv/api/suwayomi/links', ({ request }) => {
      const status = new URL(request.url).searchParams.get('status') as keyof Lists;
      return HttpResponse.json({ links: l[status] ?? [] });
    }),
    http.get('https://srv/api/suwayomi/unlinked', () =>
      HttpResponse.json({ series: l.unlinked ?? [] }),
    ),
    http.post('https://srv/api/suwayomi/links/:id/confirm', async ({ request, params }) => {
      rec(`confirm:${params.id}`, await request.json());
      return HttpResponse.json({ link: {}, needsGranularityChoice: false });
    }),
    http.post('https://srv/api/suwayomi/links/:id/reject', ({ params }) => {
      rec(`reject:${params.id}`);
      return HttpResponse.json({ link: {}, needsGranularityChoice: false });
    }),
    http.delete('https://srv/api/series/:id/suwayomi/link', ({ params }) => {
      rec(`unlink:${params.id}`);
      return HttpResponse.json({ ok: true, deleted: true });
    }),
  );
}
async function mount() {
  await mountSettingsScreen(<SuwayomiLinks />);
  await waitFor(() => expect(screen.getByTestId('links-tabs')).toBeTruthy());
}
const toasts = () => useToasts.getState().toasts.map((x) => x.message);

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  mockGoBack.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  server.use(me());
});

it('lists proposals with their match score and reason, and counts the tabs', async () => {
  serve({
    proposed: [row(1), row(2, { score: 0.82, matchReason: 'Title matches; author missing' })],
    broken: [row(3, { status: 'broken', brokenReason: 'Source removed it' })],
    confirmed: [row(4, { status: 'confirmed' })],
    unlinked: [
      {
        id: 5,
        title: 'Saga',
        contentType: 'comic',
        granularity: 'volume',
        coverUrl: null,
        rejected: false,
      },
    ],
  });
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-card-1')).toBeTruthy());
  expect(screen.getByTestId('link-score-1')).toHaveTextContent('97% match');
  expect(screen.getByTestId('link-score-2')).toHaveTextContent('82% match');
  expect(screen.getByText('Title matches; author missing')).toBeTruthy();
  expect(screen.getByText('Broken')).toBeTruthy();
  expect(screen.getByText('Source removed it')).toBeTruthy();
  expect(screen.getByText('Review 3')).toBeTruthy();
  await waitFor(() => expect(screen.getByText('Linked 1')).toBeTruthy());
  expect(screen.getByText('Not linked 1')).toBeTruthy();
});

it('Confirm links the proposed manga', async () => {
  serve({ proposed: [row(1)] });
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-confirm-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-confirm-1'));
  await waitFor(() => expect(calls).toContainEqual({ path: 'confirm:1', body: { mangaId: 101 } }));
  await waitFor(() => expect(toasts()).toContain('Linked Series 1'));
});

it('Reject drops the suggestion', async () => {
  serve({ proposed: [row(1)] });
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-reject-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-reject-1'));
  await waitFor(() => expect(calls.map((c) => c.path)).toContain('reject:1'));
  await waitFor(() => expect(toasts()).toContain('Suggestion rejected for Series 1'));
});

it('confirms every confident proposal in one go', async () => {
  serve({
    proposed: [
      row(1),
      row(2, { score: 0.5 }),
      row(3, { score: 0.95, needsGranularityChoice: true }),
      row(4, { score: 0.91 }),
    ],
  });
  await mount();
  await waitFor(() => expect(screen.getByTestId('links-confirm-confident')).toBeTruthy());
  expect(screen.getByText('Confirm 2 at 90% or more')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('links-confirm-confident'));
  await waitFor(() => expect(toasts()).toContain('Linked 2 series'));
  expect(calls.map((c) => c.path).sort()).toEqual(['confirm:1', 'confirm:4']);
});

it('a volume series asks to switch to chapters, then confirms with the choice', async () => {
  serve({ proposed: [row(1, { score: 0.8 })] });
  let n = 0;
  server.use(
    http.post('https://srv/api/suwayomi/links/:id/confirm', async ({ request }) => {
      const body = await request.json();
      calls.push({ path: 'confirm:1', body });
      n += 1;
      return n === 1
        ? HttpResponse.json(
            { error: 'needs-granularity-choice', ownedVolumeFiles: 3 },
            { status: 409 },
          )
        : HttpResponse.json({ link: {}, needsGranularityChoice: false });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-confirm-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-confirm-1'));
  await waitFor(() => expect(screen.getByTestId('granularity-through')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('granularity-through'), '120');
  await fireEvent.press(screen.getByTestId('granularity-switch'));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.body).toEqual({
    mangaId: 101,
    switchToChapters: true,
    ownedThroughChapter: 120,
  });
});

it('keeping volumes confirms without switching', async () => {
  serve({ proposed: [row(1, { score: 0.8 })] });
  let n = 0;
  server.use(
    http.post('https://srv/api/suwayomi/links/:id/confirm', async ({ request }) => {
      calls.push({ path: 'confirm:1', body: await request.json() });
      n += 1;
      return n === 1
        ? HttpResponse.json(
            { error: 'needs-granularity-choice', ownedVolumeFiles: 0 },
            { status: 409 },
          )
        : HttpResponse.json({ link: {}, needsGranularityChoice: false });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-confirm-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-confirm-1'));
  await waitFor(() => expect(screen.getByTestId('granularity-keep')).toBeTruthy());
  expect(screen.queryByTestId('granularity-through')).toBeNull();
  await fireEvent.press(screen.getByTestId('granularity-keep'));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.body).toEqual({ mangaId: 101, switchToChapters: false });
});

it('a proposal that changed says so instead of failing', async () => {
  serve({ proposed: [row(1)] });
  server.use(
    http.post('https://srv/api/suwayomi/links/:id/confirm', () =>
      HttpResponse.json({ error: 'proposal-changed' }, { status: 409 }),
    ),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-confirm-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-confirm-1'));
  await waitFor(() => expect(toasts()).toContain('This proposal changed, refreshed the list.'));
});

it('Change opens the link sheet, searches the chosen source and links a result', async () => {
  serve({ proposed: [row(1)] });
  let search: string | null = null;
  let linked: unknown = null;
  server.use(
    http.get('https://srv/api/series/:id/suwayomi/search', ({ request }) => {
      search = new URL(request.url).search;
      return HttpResponse.json({
        results: [{ mangaId: 500, title: 'Series 1 (Colored)', url: '/m/500', thumbnailUrl: null }],
      });
    }),
    http.put('https://srv/api/series/:id/suwayomi/link', async ({ request }) => {
      linked = await request.json();
      return HttpResponse.json({ link: {}, needsGranularityChoice: false });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-change-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-change-1'));
  await waitFor(() => expect(screen.getByTestId('link-query')).toBeTruthy());
  expect(screen.getByTestId('link-query').props.value).toBe('Series 1');
  await waitFor(() => expect(screen.getByTestId('link-source-2')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-source-2'));
  await fireEvent.press(screen.getByTestId('link-search'));
  await waitFor(() => expect(screen.getByTestId('link-pick-500')).toBeTruthy());
  expect(search).toContain('sourceId=2');
  expect(search).toContain('q=Series%201');
  await fireEvent.press(screen.getByTestId('link-pick-500'));
  await waitFor(() =>
    expect(linked).toMatchObject({
      sourceId: '2',
      sourceName: 'Comick',
      mangaId: 500,
      mangaTitle: 'Series 1 (Colored)',
      mangaUrl: '/m/500',
    }),
  );
  await waitFor(() => expect(toasts()).toContain('Linked Series 1'));
});

it('answering the volumes question keeps the link sheet away while the link is sent', async () => {
  serve({ proposed: [row(1)] });
  let puts = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  server.use(
    http.get('https://srv/api/series/:id/suwayomi/search', () =>
      HttpResponse.json({
        results: [{ mangaId: 500, title: 'Series 1 (Colored)', url: '/m/500', thumbnailUrl: null }],
      }),
    ),
    http.put('https://srv/api/series/:id/suwayomi/link', async () => {
      puts += 1;
      if (puts === 1) {
        return HttpResponse.json(
          { error: 'needs-granularity-choice', ownedVolumeFiles: 0 },
          { status: 409 },
        );
      }
      await gate;
      return HttpResponse.json({ link: {}, needsGranularityChoice: false });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-change-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-change-1'));
  await waitFor(() => expect(screen.getByTestId('link-source-2')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-source-2'));
  await fireEvent.press(screen.getByTestId('link-search'));
  await waitFor(() => expect(screen.getByTestId('link-pick-500')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-pick-500'));
  await waitFor(() => expect(screen.getByTestId('granularity-switch')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('granularity-switch'));
  await waitFor(() => expect(puts).toBe(2));
  // Past the handoff and the slide: the link sheet has not come back.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 900));
  });
  expect(screen.queryByTestId('link-search')).toBeNull();
  release();
  await waitFor(() => expect(toasts()).toContain('Linked Series 1'));
  expect(screen.queryByTestId('link-search')).toBeNull();
});

it('a search with no hits says so', async () => {
  serve({ proposed: [row(1)] });
  server.use(
    http.get('https://srv/api/series/:id/suwayomi/search', () =>
      HttpResponse.json({ results: [] }),
    ),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-change-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-change-1'));
  await waitFor(() => expect(screen.getByTestId('link-search')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-search'));
  await waitFor(() => expect(screen.getByTestId('link-empty')).toBeTruthy());
});

it('a broken link offers Re-link and Try again, and waits for the new search', async () => {
  serve({ broken: [row(3, { status: 'broken', brokenReason: 'gone' })] });
  let polls = 0;
  server.use(
    http.post('https://srv/api/suwayomi/links/:id/propose', () =>
      HttpResponse.json({ enqueued: true, jobId: 9 }, { status: 202 }),
    ),
    http.get('https://srv/api/jobs/9', () => {
      polls += 1;
      return HttpResponse.json({ id: 9, status: polls < 2 ? 'running' : 'completed' });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('link-relink-3')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('link-retry-3'));
  await waitFor(() => expect(screen.getByTestId('link-waiting-3')).toBeTruthy());
  await waitFor(() => expect(screen.queryByTestId('link-waiting-3')).toBeNull(), { timeout: 4000 });
});

it('Linked: Unlink keeps the downloaded chapters', async () => {
  serve({
    confirmed: [
      row(4, {
        status: 'confirmed',
        lastCheckedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      }),
    ],
  });
  await mount();
  await fireEvent.press(screen.getByTestId('links-tabs-linked'));
  await waitFor(() => expect(screen.getByTestId('link-unlink-4')).toBeTruthy());
  expect(screen.getByText('synced 12m ago')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('link-unlink-4'));
  await waitFor(() => expect(calls.map((c) => c.path)).toContain('unlink:4'));
  await waitFor(() =>
    expect(toasts()).toContain('Unlinked Series 4. Downloaded chapters are kept.'),
  );
});

it('Not linked: Find a match opens the sheet for that series', async () => {
  serve({
    unlinked: [
      {
        id: 5,
        title: 'Saga',
        contentType: 'comic',
        granularity: 'volume',
        coverUrl: null,
        rejected: true,
      },
    ],
  });
  await mount();
  await fireEvent.press(screen.getByTestId('links-tabs-none'));
  await waitFor(() => expect(screen.getByTestId('link-find-5')).toBeTruthy());
  expect(screen.getByText(/You rejected the suggestion/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('link-find-5'));
  await waitFor(() => expect(screen.getByText('Link Saga')).toBeTruthy());
});

it('empty tabs say so', async () => {
  serve();
  await mount();
  await waitFor(() => expect(screen.getByTestId('links-empty-review')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('links-tabs-linked'));
  await waitFor(() => expect(screen.getByTestId('links-empty-linked')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('links-tabs-none'));
  await waitFor(() => expect(screen.getByTestId('links-empty-none')).toBeTruthy());
});

it('asks to set up Suwayomi first when it is off', async () => {
  serve({ settings: { enabled: false } });
  await mountSettingsScreen(<SuwayomiLinks />);
  await waitFor(() => expect(screen.getByTestId('links-not-configured')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('links-setup'));
  expect(mockGoBack).toHaveBeenCalled();
});

it('members get a note and no links', async () => {
  server.use(me('user'));
  serve({ proposed: [row(1)] });
  await mountSettingsScreen(<SuwayomiLinks />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-links-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('link-card-1')).toBeNull();
});

it('a failed load offers a retry', async () => {
  serve();
  server.use(
    http.get('https://srv/api/settings/suwayomi', () => HttpResponse.json({}, { status: 500 })),
  );
  await mountSettingsScreen(<SuwayomiLinks />);
  await waitFor(() => expect(screen.getByTestId('links-error')).toBeTruthy());
});
