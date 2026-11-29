/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { push, refresh, toastError, toastSuccess } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: toastSuccess } }));

import {
  SearchReleasesDialog,
  mergeReleases,
  formatTarget,
  type CachedRelease,
  type LiveResult,
} from '@/components/series/SearchReleasesDialog';

const release = (over: Partial<CachedRelease> = {}): CachedRelease => ({
  id: 5,
  title: 'Ch 12',
  link: '',
  groupName: null,
  language: null,
  targetKind: 'chapter',
  targetLow: 12,
  targetHigh: 12,
  sizeBytes: 1024,
  seeders: 0,
  publishedAt: '2026-01-01T00:00:00Z',
  score: null,
  ownership: 'none',
  indexerName: 'Suwayomi',
  indexerKind: 'suwayomi',
  suwayomiStale: false,
  ...over,
});

const live = (
  over: Partial<LiveResult> & { score?: number | null; reason?: string } = {},
): LiveResult => {
  const { score = 90, reason, ...rest } = over;
  return {
    item: {
      guid: `g${rest.releaseId ?? Math.random()}`,
      title: 'Berserk v03 (Digital)',
      link: 'http://x/t.torrent',
      seeders: 10,
      leechers: 0,
      sizeBytes: 100 * 1024 * 1024,
      publishedAt: '2026-01-01T00:00:00Z',
      indexerId: 1,
      indexerName: 'Nyaa',
      indexerKind: 'torznab',
      infoUrl: null,
    },
    parsed: {
      targetKind: 'volume',
      targetLow: 3,
      targetHigh: 3,
      group: null,
      language: 'en',
      isBatch: false,
    },
    matchResult: reason ? { matches: false, reason } : { matches: true, score: score ?? 0 },
    ownership: 'none',
    releaseId: null,
    ...rest,
  };
};

let grabResponse: { status: number; body: unknown } = { status: 200, body: {} };
let liveResults: LiveResult[] = [];
let liveStatus = 200;
let liveErrors: { indexerId: number; indexerName?: string; message: string }[] = [];
let liveSearched: string[] | undefined = ['Nyaa'];
let fetchMock: ReturnType<typeof vi.fn>;

function renderDialog(releases: CachedRelease[]) {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url) === '/api/search/interactive') {
      return new Response(
        JSON.stringify(
          liveStatus === 200
            ? {
                results: liveResults,
                errors: liveErrors,
                ...(liveSearched ? { searchedIndexers: liveSearched } : {}),
              }
            : { error: 'Prowlarr down' },
        ),
        { status: liveStatus },
      );
    }
    if (init?.method === 'POST') {
      return new Response(JSON.stringify(grabResponse.body), { status: grabResponse.status });
    }
    return new Response(JSON.stringify({ releases }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SearchReleasesDialog
        seriesId={1}
        contentType="manga"
        open
        onOpenChange={() => undefined}
        focus={{ label: 'everything' }}
      />
    </QueryClientProvider>,
  );
  return qc;
}

const releasesFetches = () =>
  fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith('/releases') && !i?.method).length;

describe('mergeReleases', () => {
  it('a live result for a known release replaces the cached row; matches sort first', () => {
    const rows = mergeReleases(
      [release({ id: 5, score: 50 }), release({ id: 6, score: 99 })],
      [live({ releaseId: 5, score: 80 }), live({ releaseId: null, reason: 'language' })],
    );
    expect(rows.map((r) => r.key.split(':')[0])).toEqual(['cached', 'live', 'live']);
    expect(rows[0]!.score).toBe(99);
    expect(rows[2]!.reason).toBe('language');
  });
  it('formats targets per content type', () => {
    expect(formatTarget('manga', 'volume', 1, 11)).toBe('Vol. 1-11');
    expect(formatTarget('comic', 'volume', 4, 4)).toBe('#4');
    expect(formatTarget('manga', 'chapter', 198, null)).toBe('Ch. 198');
    expect(formatTarget('manga', 'batch', null, null)).toBe('Batch');
  });
});

describe('SearchReleasesDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    liveResults = [];
    liveStatus = 200;
    liveErrors = [];
    liveSearched = ['Nyaa'];
    grabResponse = { status: 200, body: {} };
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('explains releases and shows cached releases with their source', async () => {
    renderDialog([release()]);
    expect(await screen.findByText('Suwayomi')).toBeTruthy();
    expect(screen.getByText(/A release is a download an indexer offers/)).toBeTruthy();
    expect(screen.getByText(/Stored releases seen by automatic searches/)).toBeTruthy();
    expect(screen.getByText('Ch. 12')).toBeTruthy();
  });

  it('shows Old link and disables grab for stale Suwayomi releases', async () => {
    renderDialog([release({ suwayomiStale: true })]);
    expect(await screen.findByText('Old link')).toBeTruthy();
    const btn = screen.getByRole('button', { name: 'Grab' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it('owned releases show On disk instead of a grab button', async () => {
    renderDialog([release({ ownership: 'in-library' })]);
    expect(await screen.findByText('On disk')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Grab' })).toBeNull();
  });

  it.each(['already-grabbed', 'duplicate-grab'])('toasts for %s', async (code) => {
    grabResponse = { status: 409, body: { error: 'raw', code } };
    renderDialog([release()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Grab' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Already downloading or downloaded'),
    );
  });

  it('offers View download when the conflict names a download', async () => {
    grabResponse = { status: 409, body: { error: 'raw', code: 'duplicate-grab', downloadId: 7 } };
    renderDialog([release()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Grab' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Already downloading or downloaded', {
        action: { label: 'View download', onClick: expect.any(Function) },
      }),
    );
  });

  it('a grab invalidates the live acquisition tiles', async () => {
    const qc = renderDialog([release()]);
    const inv = vi.spyOn(qc, 'invalidateQueries');
    fireEvent.click(await screen.findByRole('button', { name: 'Grab' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Grabbed'));
    expect(inv).toHaveBeenCalledWith({ queryKey: ['series-acquisition', 1] });
  });

  it('toasts and refetches for suwayomi-not-linked', async () => {
    grabResponse = { status: 409, body: { error: 'raw', code: 'suwayomi-not-linked' } };
    renderDialog([release()]);
    await screen.findByText('Suwayomi');
    const before = releasesFetches();
    fireEvent.click(screen.getByRole('button', { name: 'Grab' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'This release is from a manga the series is no longer linked to',
      ),
    );
    await waitFor(() => expect(releasesFetches()).toBe(before + 1));
  });

  it('toasts setup action for 503 suwayomi hint', async () => {
    grabResponse = { status: 503, body: { error: 'down', hint: 'configure /settings/suwayomi' } };
    renderDialog([release()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Grab' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    const [msg, opts] = toastError.mock.calls[0] ?? [];
    expect(msg).toBe('Suwayomi is not set up');
    opts.action.onClick();
    expect(push).toHaveBeenCalledWith('/settings/suwayomi');
  });

  it('keeps body.error otherwise', async () => {
    grabResponse = { status: 500, body: { error: 'kaboom' } };
    renderDialog([release()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Grab' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('kaboom'));
  });

  it('opens on stored releases without asking the indexers', async () => {
    liveResults = [live({ releaseId: null })];
    renderDialog([release()]);
    expect(await screen.findByText('Ch. 12')).toBeTruthy();
    // Give an eager search a chance to fire.
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/search/interactive')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Search indexers now' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/search/interactive')).toBe(
        true,
      ),
    );
    expect(await screen.findByText('Berserk v03 (Digital)')).toBeTruthy();
  });

  it('shows the release group column', async () => {
    liveResults = [
      live({
        releaseId: null,
        parsed: {
          targetKind: 'volume',
          targetLow: 3,
          targetHigh: 3,
          group: 'LuCaZ',
          language: 'en',
          isBatch: false,
        },
      }),
    ];
    renderDialog([release({ groupName: 'Danke-Empire' })]);
    const table = await screen.findByRole('table', { name: 'Releases' });
    expect(within(table).getByRole('columnheader', { name: 'Group' })).toBeTruthy();
    expect(within(table).getByText('Danke-Empire')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search indexers now' }));
    expect(await within(table).findByText('LuCaZ')).toBeTruthy();
  });

  it('live results: non-matches show with their reason, can be hidden, force grab asks first', async () => {
    liveResults = [live({ releaseId: null, reason: 'language' })];
    renderDialog([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Search indexers now' }));
    const table = await screen.findByRole('table', { name: 'Releases' });
    expect(within(table).getByText('Language')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Hide non-matching'));
    expect(await screen.findByText(/that don't match are hidden/)).toBeTruthy();
    expect(within(table).queryByRole('button', { name: 'Force grab' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Hide non-matching'));
    fireEvent.click(within(table).getByRole('button', { name: 'Force grab' }));
    expect(within(table).getByRole('button', { name: 'Sure?' })).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Sure?' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/search/interactive/grab')).toBe(
        true,
      ),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const grabCall = fetchMock.mock.calls.find(
      ([u]) => String(u) === '/api/search/interactive/grab',
    );
    expect(JSON.parse(String(grabCall?.[1]?.body)).force).toBe(true);
  });

  it('a stored rejected release is flagged and force-grabs after the confirm', async () => {
    renderDialog([release({ rejectedAt: '2026-01-02T00:00:00Z' })]);
    const table = await screen.findByRole('table', { name: 'Releases' });
    expect(within(table).getByText('Rejected')).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Force grab' }));
    fireEvent.click(within(table).getByRole('button', { name: 'Sure?' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Grabbed'));
    const call = fetchMock.mock.calls.find(
      ([u, i]) => String(u) === '/api/releases/5/grab' && i?.method === 'POST',
    );
    expect(JSON.parse(String(call?.[1]?.body)).force).toBe(true);
  });

  it('shows the error state when the live search fails and nothing is cached', async () => {
    liveStatus = 502;
    renderDialog([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Search indexers now' }));
    expect(await screen.findByText('No indexer answered')).toBeTruthy();
    expect(screen.getByText('Prowlarr down')).toBeTruthy();
  });

  it('says no indexer is set up for the content type, with a link to fix it', async () => {
    liveSearched = [];
    renderDialog([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Search indexers now' }));
    expect(await screen.findByText('No indexer is set up for manga')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Indexer settings/ }).getAttribute('href')).toBe(
      '/settings/indexers',
    );
  });

  it('shows a per-indexer error strip when some indexers failed', async () => {
    liveResults = [live({ releaseId: null })];
    liveSearched = ['Nyaa', 'Prowlarr'];
    liveErrors = [
      { indexerId: 2, indexerName: 'Prowlarr', message: 'HTTP 500' },
      { indexerId: 2, indexerName: 'Prowlarr', message: 'HTTP 502' },
    ];
    renderDialog([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Search indexers now' }));
    const strip = await screen.findByRole('status', { name: 'Indexer errors' });
    expect(within(strip).getByText(/Prowlarr/)).toBeTruthy();
    expect(within(strip).getByText(/HTTP 500/)).toBeTruthy();
  });

  it('offers torrent-client settings on a 503 without a torrent client', async () => {
    grabResponse = {
      status: 503,
      body: { error: 'no torrent client configured', hint: 'configure /settings/download-clients' },
    };
    renderDialog([release({ indexerKind: 'torznab', indexerName: 'Nyaa' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Grab' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    const [msg, opts] = toastError.mock.calls[0] ?? [];
    expect(msg).toBe('No torrent client is set up');
    opts.action.onClick();
    expect(push).toHaveBeenCalledWith('/settings/download-clients');
  });

  it('a live grab reads the conflict code', async () => {
    liveResults = [live({ releaseId: null })];
    grabResponse = {
      status: 409,
      body: { error: 'torrent already grabbed', code: 'already-grabbed' },
    };
    renderDialog([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Search indexers now' }));
    const table = await screen.findByRole('table', { name: 'Releases' });
    fireEvent.click(within(table).getByRole('button', { name: 'Grab' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Already downloading or downloaded'),
    );
  });
});
