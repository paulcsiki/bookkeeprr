/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PendingLinksList } from '@/app/(app)/settings/suwayomi/links/PendingLinksList';
import { SUWAYOMI_KEYS, seriesReleasesKey } from '@/components/suwayomi/api';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/components/suwayomi/LinkSearchDialog', () => ({ LinkSearchDialog: () => null }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

const row = {
  id: 1,
  seriesId: 1,
  sourceId: 's1',
  sourceName: 'Src',
  mangaId: 101,
  mangaTitle: 'Manga 1',
  mangaUrl: '/m',
  thumbnailUrl: null,
  chapterCount: 42,
  status: 'proposed',
  score: 0.9,
  brokenReason: null,
  createdAt: '2026-01-01',
  confirmedAt: null,
  lastCheckedAt: null,
  series: {
    id: 1,
    title: 'Series 1',
    contentType: 'manga',
    granularity: 'chapter',
    coverUrl: null,
  },
  needsGranularityChoice: false,
};

describe('row actions refresh the series card queries', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/suwayomi/links?status=proposed')) return json({ links: [row] });
      if (url.startsWith('/api/suwayomi/links?status=broken')) return json({ links: [] });
      return json({ ok: true });
    });
  });

  it('Reject invalidates the series link and releases queries', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(SUWAYOMI_KEYS.seriesLink(1), { link: row });
    qc.setQueryData(seriesReleasesKey(1), { releases: [] });
    render(
      <QueryClientProvider client={qc}>
        <PendingLinksList configured />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(qc.getQueryState(SUWAYOMI_KEYS.seriesLink(1))!.isInvalidated).toBe(true),
    );
    expect(qc.getQueryState(seriesReleasesKey(1))!.isInvalidated).toBe(true);
  });

  it('Confirm refreshes server props now and again after its poll completes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockFetch.mockImplementation(async (url: string) => {
        if (url.startsWith('/api/suwayomi/links?status=proposed')) return json({ links: [row] });
        if (url.startsWith('/api/suwayomi/links?status=broken')) return json({ links: [] });
        if (url === '/api/suwayomi/links/1/confirm')
          return json({ link: row, needsGranularityChoice: false, pollJobId: 4 });
        if (url === '/api/jobs/4') return json({ id: 4, status: 'completed', resultJson: null });
        return json({ ok: true });
      });
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <PendingLinksList configured />
        </QueryClientProvider>,
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
