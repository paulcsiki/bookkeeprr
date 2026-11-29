/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { SuwayomiAddFlow } from '@/components/suwayomi/SuwayomiAddFlow';
import { DiscoverDetailDialog } from '@/app/(app)/discover/DiscoverDetailDialog';
import type { DiscoverResult } from '@/app/api/discover/search/route';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

const SUWAYOMI_RESULT: DiscoverResult = {
  contentType: 'manga',
  source: 'suwayomi',
  sourceId: 'suwayomi:55:77',
  title: 'Source Title',
  coverUrl: '/api/v1/manga/77/thumbnail',
  author: null,
  description: null,
  inLib: false,
  suwayomi: {
    sourceId: '55',
    sourceName: 'Zinmanga',
    lang: 'en',
    mangaId: 77,
    url: '/manga/source-title',
    realUrl: 'https://zin.example/manga/source-title',
    genres: ['Action'],
    status: 'ONGOING',
  },
} as DiscoverResult;

function metaResult(id: number, title: string, contentType: 'manga' | 'comic' = 'manga') {
  return {
    contentType,
    source: contentType === 'comic' ? 'comicvine' : 'anilist',
    sourceId: String(id),
    title,
    coverUrl: null,
    year: 2020,
    inLib: false,
    sources: contentType === 'comic' ? { comicvine: id } : { anilist: id },
  };
}

type Candidate = { result: unknown; library: unknown };
type Routes = {
  candidates?: Candidate[];
  comicCandidates?: Candidate[];
  linkedSeries?: { seriesId: number; title: string } | null;
  seriesResponse?: unknown;
};

const calls: { url: string; init?: RequestInit }[] = [];

function route(r: Routes = {}): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.startsWith('/api/suwayomi/match')) {
      const ct = new URL(url, 'http://x').searchParams.get('contentType');
      return json({
        candidates: ct === 'comic' ? (r.comicCandidates ?? []) : (r.candidates ?? []),
        linkedSeries: r.linkedSeries ?? null,
      });
    }
    if (url === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
    if (url === '/api/readarr/v1/rootfolder') return json([]);
    if (url === '/api/series' && init?.method === 'POST')
      return json(
        r.seriesResponse ?? {
          id: 40,
          titleEnglish: 'Added',
          suwayomiLink: { ok: true, pollJobId: null, needsGranularityChoice: false },
        },
        201,
      );
    if (url === '/api/series/12/suwayomi/link' && init?.method === 'PUT')
      return json({ link: { id: 1 }, needsGranularityChoice: false, pollJobId: null });
    if (url === '/api/suwayomi/manga/77')
      return json({
        mangaId: 77,
        title: 'Source Title',
        url: '/manga/source-title',
        realUrl: null,
        thumbnailUrl: null,
        author: null,
        artist: null,
        description: null,
        genres: ['Action', 'Drama'],
        status: 'ONGOING',
        sourceId: '55',
        sourceName: 'Zinmanga',
        chapterCount: 42,
      });
    return json({}, 404);
  });
}

function renderFlow(onClose = vi.fn(), onAdded?: (id?: number) => void): ReturnType<typeof vi.fn> {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SuwayomiAddFlow result={SUWAYOMI_RESULT} onClose={onClose} onAdded={onAdded} />
    </QueryClientProvider>,
  );
  return onClose;
}

function postedSeriesBody(): Record<string, unknown> {
  const post = calls.find((c) => c.url === '/api/series' && c.init?.method === 'POST');
  expect(post).toBeDefined();
  return JSON.parse(String(post!.init!.body)) as Record<string, unknown>;
}

describe('SuwayomiAddFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.setPointerCapture = () => undefined;
    Element.prototype.releasePointerCapture = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });

  it('adds the picked candidate with the Suwayomi link and chapter granularity', async () => {
    route({
      candidates: [
        { result: metaResult(101, 'First Match'), library: null },
        { result: metaResult(202, 'Second Match'), library: null },
      ],
    });
    renderFlow();
    const first = await screen.findByRole('radio', { name: /First Match/ });
    expect(first.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /Second Match/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const add = await screen.findByRole('button', { name: 'Add' });
    fireEvent.click(add);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Added and linked "Added"'));
    const body = postedSeriesBody();
    expect(body.contentType).toBe('manga');
    expect(body.anilistId).toBe(202);
    expect(body.granularity).toBe('chapter');
    const link = body.suwayomiLink as Record<string, unknown>;
    expect(link.mangaId).toBe(77);
    expect(link.sourceId).toBe('55');
    expect(link.sourceName).toBe('Zinmanga');
    expect(link.mangaTitle).toBe('Source Title');
    expect(link.mangaUrl).toBe('/manga/source-title');
    expect(link.thumbnailUrl).toBe('/api/v1/manga/77/thumbnail');
  });

  it('searches with the Suwayomi title, source and manga', async () => {
    route({ candidates: [] });
    renderFlow();
    await screen.findByText(/No match - use the source's details/);
    const match = calls.find((c) => c.url.startsWith('/api/suwayomi/match'))!;
    const qs = new URL(match.url, 'http://x').searchParams;
    expect(qs.get('contentType')).toBe('manga');
    expect(qs.get('q')).toBe('Source Title');
    expect(qs.get('sourceId')).toBe('55');
    expect(qs.get('mangaId')).toBe('77');
  });

  it('links an id match to the existing series instead of adding', async () => {
    route({
      candidates: [
        {
          result: metaResult(101, 'Owned Match'),
          library: { seriesId: 12, title: 'Owned Series', kind: 'id' },
        },
      ],
    });
    const onAdded = vi.fn();
    const onClose = renderFlow(vi.fn(), onAdded);
    expect(await screen.findByText('Already in your library')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Link to existing series' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdded).toHaveBeenCalledWith(12);
    const put = calls.find((c) => c.url === '/api/series/12/suwayomi/link');
    expect(put?.init?.method).toBe('PUT');
    expect(JSON.parse(String(put!.init!.body)).mangaId).toBe(77);
    expect(calls.some((c) => c.url === '/api/series' && c.init?.method === 'POST')).toBe(false);
  });

  it('offers Link to it or Add anyway for a title-only match', async () => {
    route({
      candidates: [
        {
          result: metaResult(101, 'Same Name'),
          library: { seriesId: 12, title: 'Same Name', kind: 'title' },
        },
      ],
    });
    renderFlow();
    expect(await screen.findByText('A series with this title is in your library')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link to it' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add anyway' }));
    expect(await screen.findByRole('button', { name: 'Add' })).toBeTruthy();
  });

  it('shows the series this manga is already linked to', async () => {
    route({ candidates: [], linkedSeries: { seriesId: 9, title: 'Linked One' } });
    renderFlow();
    const link = await screen.findByRole('link', { name: 'Linked One' });
    expect(link.getAttribute('href')).toBe('/library/9');
    expect(screen.getByText(/Already linked to/)).toBeTruthy();
  });

  it('hides the no-match option for comics', async () => {
    route({
      candidates: [{ result: metaResult(101, 'Manga Match'), library: null }],
      comicCandidates: [{ result: metaResult(5, 'Comic Match', 'comic'), library: null }],
    });
    renderFlow();
    expect(await screen.findByText(/No match - use the source's details/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Comic' }));
    expect(await screen.findByRole('radio', { name: /Comic Match/ })).toBeTruthy();
    expect(screen.queryByText(/No match - use the source's details/)).toBeNull();
    expect(screen.getByText('Comics need a ComicVine match.')).toBeTruthy();
  });

  it('still offers the source details when the match search fails', async () => {
    route();
    const base = mockFetch.getMockImplementation() as (
      url: string,
      init?: RequestInit,
    ) => Promise<Response>;
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) =>
      url.startsWith('/api/suwayomi/match')
        ? json({ error: 'Suwayomi is not configured' }, 409)
        : base(url, init),
    );
    renderFlow();
    expect(await screen.findByText('Suwayomi is not configured')).toBeTruthy();
    const none = screen.getByRole('radio', { name: /No match - use the source's details/ });
    expect(none.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('button', { name: 'Add' })).toBeTruthy();
  });

  it('adds a no-match manga from the source details with no provider ids', async () => {
    route({ candidates: [{ result: metaResult(101, 'Wrong Match'), library: null }] });
    renderFlow();
    fireEvent.click(
      await screen.findByRole('radio', { name: /No match - use the source's details/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const body = postedSeriesBody();
    expect(body.contentType).toBe('manga');
    expect('anilistId' in body).toBe(false);
    expect('malId' in body).toBe(false);
    expect(body.titleEnglish).toBe('Source Title');
    expect((body.suwayomiLink as { mangaId: number }).mangaId).toBe(77);
  });
});

describe('DiscoverDetailDialog for a Suwayomi result', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
  });

  it('renders the Suwayomi detail with null author and description', async () => {
    route();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DiscoverDetailDialog result={SUWAYOMI_RESULT} open onOpenChange={vi.fn()} />
      </QueryClientProvider>,
    );
    const chapters = await screen.findByText('42 chapters');
    expect(chapters.className).toContain('font-mono');
    const status = screen.getByText('ONGOING');
    expect(status.className).toContain('font-mono');
    expect(screen.getByText(/^Zinmanga · EN( · \d+ chapters?)?$/)).toBeTruthy();
    expect(screen.getByText('Drama')).toBeTruthy();
    expect(screen.queryByText('Synopsis')).toBeNull();
    expect(calls.some((c) => c.url === '/api/suwayomi/manga/77')).toBe(true);
    // No quick-add split button for Suwayomi results.
    expect(screen.queryByRole('button', { name: 'More add options' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('radiogroup', { name: 'Metadata match' })).toBeTruthy();
  });

  function renderDialog(result: DiscoverResult, hint?: 'all' | 'manga' | 'comic'): void {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DiscoverDetailDialog
          result={result}
          open
          onOpenChange={vi.fn()}
          {...(hint ? { contentTypeHint: hint } : {})}
        />
      </QueryClientProvider>,
    );
  }

  it('keeps Add for a title-only in-library guess so the match step can link', async () => {
    route({
      candidates: [
        {
          result: metaResult(101, 'Owned Match'),
          library: { seriesId: 12, title: 'Owned Series', kind: 'id' },
        },
      ],
    });
    renderDialog({ ...SUWAYOMI_RESULT, inLib: true });
    // The badge may stay; the action must still be Add.
    expect(screen.getAllByText('In library').length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Link to existing series' }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/series/12/suwayomi/link')).toBe(true),
    );
  });

  it('marks the title added once the add flow creates the series', async () => {
    route({ candidates: [{ result: metaResult(101, 'First Match'), library: null }] });
    renderDialog(SUWAYOMI_RESULT);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByRole('radio', { name: /First Match/ });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const sheet = await screen.findByRole('dialog', { name: /Add First Match/ });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add' })).toBeNull());
    expect(screen.getAllByText('In library').length).toBeGreaterThan(0);
  });

  it('starts the match step on comics when Discover is filtered to comics', async () => {
    route();
    renderDialog(SUWAYOMI_RESULT, 'comic');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByRole('radiogroup', { name: 'Metadata match' });
    const match = calls.find((c) => c.url.startsWith('/api/suwayomi/match'))!;
    expect(new URL(match.url, 'http://x').searchParams.get('contentType')).toBe('comic');
  });
});

describe('DiscoverDetailDialog for a metadata result', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
  });

  it('shows In library after Add & configure creates the series', async () => {
    route();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DiscoverDetailDialog
          result={metaResult(101, 'Meta Manga') as DiscoverResult}
          open
          onOpenChange={vi.fn()}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More add options' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add & configure' }));
    const sheet = await screen.findByRole('dialog', { name: /Add Meta Manga/ });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'More add options' })).toBeNull(),
    );
    expect(screen.getAllByText('In library').length).toBeGreaterThan(0);
  });
});
