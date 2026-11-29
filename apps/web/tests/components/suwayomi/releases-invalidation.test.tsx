/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SuwayomiLinkCard } from '@/app/(app)/library/[id]/SuwayomiLinkCard';
import { LinkSearchDialog } from '@/components/suwayomi/LinkSearchDialog';
import { seriesReleasesKey } from '@/components/suwayomi/api';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

const link = {
  id: 1,
  seriesId: 5,
  sourceId: 's1',
  sourceName: 'MangaPlus',
  mangaId: 77,
  mangaTitle: 'Berserk',
  mangaUrl: '/manga/77',
  thumbnailUrl: null,
  chapterCount: 364,
  status: 'confirmed',
  score: null,
  brokenReason: null,
  createdAt: '2026-01-01',
  confirmedAt: '2026-01-02',
  lastCheckedAt: null,
};
const SETTINGS = {
  enabled: true,
  baseUrl: 'http://s',
  authMode: 'none',
  username: '',
  password: '',
  preferredSources: [{ id: '22', name: 'Beta' }],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};
const series = {
  id: 5,
  title: 'Berserk',
  granularity: 'volume' as const,
  ownedThroughChapter: null,
};

function client(): QueryClient {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['series-releases', 5], { releases: [] });
  return qc;
}
const stale = (qc: QueryClient): boolean => qc.getQueryState(['series-releases', 5])!.isInvalidated;

function renderCard(qc: QueryClient): void {
  render(
    <QueryClientProvider client={qc}>
      <SuwayomiLinkCard series={series} ownedVolumeFiles={0} />
    </QueryClientProvider>,
  );
}

describe('releases query invalidation after link changes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('exports the key the Search releases dialog uses', () => {
    expect(seriesReleasesKey(5)).toEqual(['series-releases', 5]);
  });

  it('confirming a proposal invalidates the releases query', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/series/5/suwayomi/link' && !init?.method)
        return json({ link: { ...link, status: 'proposed' }, needsGranularityChoice: false });
      return json({ ok: true });
    });
    const qc = client();
    renderCard(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(stale(qc)).toBe(true));
  });

  it('unlinking invalidates the releases query', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/series/5/suwayomi/link' && !init?.method)
        return json({ link, needsGranularityChoice: false });
      return json({ ok: true });
    });
    const qc = client();
    renderCard(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink series' }));
    await waitFor(() => expect(stale(qc)).toBe(true));
  });

  it('LinkSearchDialog picking a result invalidates the releases query', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/suwayomi') return json(SETTINGS);
      if (url === '/api/settings/suwayomi/sources')
        return json({ sources: [{ id: '22', displayName: 'Beta', lang: 'en', isNsfw: false }] });
      if (url.startsWith('/api/series/5/suwayomi/search'))
        return json({
          results: [{ mangaId: 9, title: 'Found It', url: '/m/9', thumbnailUrl: null }],
        });
      if (url === '/api/series/5/suwayomi/link' && init?.method === 'PUT')
        return json({ link: { id: 1 }, needsGranularityChoice: false });
      return json({}, 404);
    });
    const qc = client();
    render(
      <QueryClientProvider client={qc}>
        <LinkSearchDialog open seriesId={5} seriesTitle="S" onPicked={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const trigger = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(trigger.textContent).toContain('Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Found It/ }));
    await waitFor(() => expect(stale(qc)).toBe(true));
  });
});
