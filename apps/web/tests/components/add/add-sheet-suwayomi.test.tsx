/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AddSheet } from '@/components/add/AddSheet';
import { ComicAddSheet } from '@/app/(app)/add/ComicAddSheet';
import type { SuwayomiAddContext } from '@/components/suwayomi/SuwayomiAddFlow';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

const CONTEXT: SuwayomiAddContext = {
  link: {
    sourceId: '55',
    sourceName: 'Zinmanga',
    mangaId: 77,
    mangaTitle: 'Source Title',
    mangaUrl: '/manga/source-title',
    thumbnailUrl: '/thumb',
    chapterCount: 42,
  },
  fallback: { title: 'Source Title', coverUrl: null, description: null, author: null },
};

let posted: Record<string, unknown> | null = null;
const jobCalls: string[] = [];

function route(seriesResponse: unknown): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
    if (url === '/api/series' && init?.method === 'POST') {
      posted = JSON.parse(String(init.body)) as Record<string, unknown>;
      return json(seriesResponse, 201);
    }
    if (url.startsWith('/api/jobs/')) {
      jobCalls.push(url);
      return json({ status: 'completed' });
    }
    return json({}, 404);
  });
}

function wrap(node: React.ReactNode): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

const MANGA_HIT = {
  anilistId: 101,
  malId: null,
  titleEnglish: 'Meta Title',
  titleRomaji: null,
  titleNative: null,
  coverUrl: null,
  status: 'releasing' as const,
  format: null,
  startYear: 2020,
  author: null,
};

describe('AddSheet with a Suwayomi context', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    posted = null;
    jobCalls.length = 0;
  });

  it('defaults to chapters, sends the link and reports success', async () => {
    route({
      id: 40,
      titleEnglish: 'Meta Title',
      suwayomiLink: { ok: true, pollJobId: null, needsGranularityChoice: false },
    });
    wrap(<AddSheet hit={MANGA_HIT} onClose={vi.fn()} suwayomi={CONTEXT} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Added and linked "Meta Title"'),
    );
    expect(posted?.granularity).toBe('chapter');
    expect(posted?.suwayomiLink).toEqual(CONTEXT.link);
  });

  it('reports a failed link while keeping the added series', async () => {
    route({
      id: 40,
      titleEnglish: 'Meta Title',
      suwayomiLink: { ok: false, error: 'Suwayomi is unreachable' },
    });
    const onClose = vi.fn();
    wrap(<AddSheet hit={MANGA_HIT} onClose={onClose} suwayomi={CONTEXT} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        'Added "Meta Title". Linking failed: Suwayomi is unreachable',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for the granularity when a volume add is refused, then saves the link', async () => {
    route({
      id: 40,
      titleEnglish: 'Meta Title',
      suwayomiLink: { ok: false, error: 'needs-granularity-choice', ownedVolumeFiles: 0 },
    });
    let put: { url: string; body: Record<string, unknown> } | null = null;
    const base = mockFetch.getMockImplementation() as (
      url: string,
      init?: RequestInit,
    ) => Promise<Response>;
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/series/40/suwayomi/link' && init?.method === 'PUT') {
        put = { url, body: JSON.parse(String(init.body)) as Record<string, unknown> };
        return json({ link: { id: 1 }, needsGranularityChoice: false, pollJobId: null });
      }
      return base(url, init);
    });
    const onClose = vi.fn();
    wrap(<AddSheet hit={MANGA_HIT} onClose={onClose} suwayomi={CONTEXT} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Switch to chapters' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Added and linked "Meta Title"'),
    );
    expect(put).not.toBeNull();
    expect(put!.body).toEqual({ ...CONTEXT.link, switchToChapters: true });
    expect(toast.warning).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps volume granularity and no link without a Suwayomi context', async () => {
    route({ id: 40, titleEnglish: 'Meta Title' });
    wrap(<AddSheet hit={MANGA_HIT} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Added "Meta Title"', {
        description: 'Searching for releases now.',
        action: expect.objectContaining({ label: 'View series' }),
      }),
    );
    expect(posted?.granularity).toBe('volume');
    expect(posted && 'suwayomiLink' in posted).toBe(false);
  });
});

describe('ComicAddSheet with a Suwayomi context', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    posted = null;
  });

  it('sends the link and reports success', async () => {
    route({
      id: 41,
      titleEnglish: 'Comic Title',
      suwayomiLink: { ok: true, pollJobId: null, needsGranularityChoice: false },
    });
    wrap(
      <ComicAddSheet
        hit={{
          comicvineId: 5,
          name: 'Comic Title',
          publisher: null,
          startYear: null,
          issueCount: null,
          coverUrl: null,
          description: null,
        }}
        onClose={vi.fn()}
        suwayomi={CONTEXT}
      />,
    );
    const add = await screen.findByRole('button', { name: 'Add to library' });
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(add);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Added and linked "Comic Title"'),
    );
    expect(posted?.contentType).toBe('comic');
    expect(posted?.suwayomiLink).toEqual(CONTEXT.link);
  });
});
