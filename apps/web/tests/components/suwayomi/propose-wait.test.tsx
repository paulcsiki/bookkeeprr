/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PendingLinksList } from '@/app/(app)/settings/suwayomi/links/PendingLinksList';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/components/suwayomi/LinkSearchDialog', () => ({ LinkSearchDialog: () => null }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function item(status: 'proposed' | 'broken'): object {
  return {
    id: 2,
    seriesId: 2,
    sourceId: 's1',
    sourceName: 'Src',
    mangaId: 102,
    mangaTitle: 'Manga 2',
    mangaUrl: '/m',
    thumbnailUrl: null,
    chapterCount: 42,
    status,
    score: 0.9,
    brokenReason: status === 'broken' ? 'gone' : null,
    createdAt: '2026-01-01',
    confirmedAt: null,
    lastCheckedAt: null,
    series: {
      id: 2,
      title: 'Series 2',
      contentType: 'manga',
      granularity: 'chapter',
      coverUrl: null,
    },
    needsGranularityChoice: false,
  };
}

let jobStatus: string;
let resultJson: string | null = null;
let proposedRows: object[];
let brokenRows: object[];

function route(url: string, init?: RequestInit): Promise<Response> {
  if (url.startsWith('/api/suwayomi/links?status=proposed'))
    return Promise.resolve(json({ links: proposedRows }));
  if (url.startsWith('/api/suwayomi/links?status=broken'))
    return Promise.resolve(json({ links: brokenRows }));
  if (url === '/api/suwayomi/links/2/propose' && init?.method === 'POST')
    return Promise.resolve(json({ enqueued: true, jobId: 7 }, 202));
  if (url === '/api/jobs/7')
    return Promise.resolve(json({ id: 7, status: jobStatus, error: 'boom', resultJson }));
  return Promise.resolve(json({}, 404));
}

async function flush(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function mount(): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PendingLinksList configured />
    </QueryClientProvider>,
  );
}

describe('Try again waits for the propose job', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobStatus = 'running';
    resultJson = null;
    proposedRows = [];
    brokenRows = [item('broken')];
    mockFetch.mockImplementation(route);
  });
  afterEach(() => vi.useRealTimers());

  it('shows a pending state, then refreshes the list once the job completes', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await flush(100);
    expect(screen.getByText('Looking for a match')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Re-link' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    // The job writes a new proposal, then finishes.
    brokenRows = [];
    proposedRows = [item('proposed')];
    jobStatus = 'completed';
    await flush(2500);
    expect(await screen.findByRole('button', { name: 'Confirm' })).toBeTruthy();
    expect(screen.queryByText('Looking for a match')).toBeNull();
  });

  it('toasts an error when the job fails', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await flush(100);
    jobStatus = 'failed';
    await flush(2500);
    expect(toast.error).toHaveBeenCalled();
    expect(screen.queryByText('Looking for a match')).toBeNull();
  });

  it('treats a completed job whose result carries an error as a failure', async () => {
    resultJson = JSON.stringify({ proposed: 0, noMatch: 0, skipped: 0, error: 'bad credentials' });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await flush(100);
    jobStatus = 'completed';
    await flush(2500);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('bad credentials'));
  });

  it('a completed job with a null result error is not a failure', async () => {
    resultJson = JSON.stringify({ proposed: 1, noMatch: 0, skipped: 0, error: null });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await flush(100);
    jobStatus = 'completed';
    await flush(2500);
    expect(toast.error).not.toHaveBeenCalled();
  });
});
