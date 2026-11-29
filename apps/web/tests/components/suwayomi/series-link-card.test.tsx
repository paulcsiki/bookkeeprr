/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SuwayomiLinkCard } from '@/app/(app)/library/[id]/SuwayomiLinkCard';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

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

type Series = {
  id: number;
  title: string;
  granularity: 'volume' | 'chapter';
  ownedThroughChapter: number | null;
};
const baseSeries: Series = {
  id: 5,
  title: 'Berserk',
  granularity: 'volume',
  ownedThroughChapter: null,
};

function setup(
  resp: { link: unknown; needsGranularityChoice?: boolean },
  series: Series = baseSeries,
): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/series/5/suwayomi/link' && !init?.method) {
      return json({ needsGranularityChoice: false, ...resp });
    }
    return json({ ok: true, link, needsGranularityChoice: false });
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SuwayomiLinkCard series={series} ownedVolumeFiles={3} />
    </QueryClientProvider>,
  );
}

function callsWith(method: string): [string, RequestInit][] {
  return (mockFetch.mock.calls as [string, RequestInit][]).filter(([, i]) => i?.method === method);
}

describe('SuwayomiLinkCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('no link: shows not linked and a Link button that opens the search dialog', async () => {
    setup({ link: null });
    expect(await screen.findByText(/Not linked\./)).toBeTruthy();
    expect(screen.getByTestId('suwayomi-link-card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Link a source' }));
    expect(await screen.findByText('Link to a Suwayomi manga')).toBeTruthy();
  });

  it('link load failure: shows an error with Retry and no Link button', async () => {
    let fail = true;
    mockFetch.mockImplementation(async () =>
      fail ? json({ error: 'boom' }, 500) : json({ link: null, needsGranularityChoice: false }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SuwayomiLinkCard series={baseSeries} ownedVolumeFiles={0} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Could not load the Suwayomi link')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Link a source' })).toBeNull();
    expect(screen.queryByText(/Not linked\./)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Not linked\./)).toBeTruthy();
  });

  it('proposed: Confirm posts confirm with the mangaId; Reject posts reject', async () => {
    setup({ link: { ...link, status: 'proposed' } });
    expect(await screen.findByText('Suggested')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(callsWith('POST')).toHaveLength(1));
    expect(callsWith('POST')[0]![0]).toBe('/api/suwayomi/links/5/confirm');
    expect(JSON.parse(callsWith('POST')[0]![1].body as string)).toEqual({ mangaId: 77 });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(callsWith('POST')).toHaveLength(2));
    expect(callsWith('POST')[1]![0]).toBe('/api/suwayomi/links/5/reject');
  });

  it('confirmed: shows link with Change and Unlink', async () => {
    setup({ link });
    expect(await screen.findByText('Linked')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unlink' })).toBeTruthy();
  });

  it('unlink asks to confirm, then DELETEs', async () => {
    setup({ link });
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink' }));
    expect(callsWith('DELETE')).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink series' }));
    await waitFor(() => expect(callsWith('DELETE')).toHaveLength(1));
    expect(callsWith('DELETE')[0]![0]).toBe('/api/series/5/suwayomi/link');
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('needs granularity choice: shows message and Switch flow PUTs link fields plus choice', async () => {
    setup({ link, needsGranularityChoice: true });
    expect(await screen.findByText(/Suwayomi can't fill this series/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chapters' }));
    const input = await screen.findByLabelText('Your volumes cover up to which chapter?');
    fireEvent.change(input, { target: { value: '60' } });
    const buttons = screen.getAllByRole('button', { name: 'Switch to chapters' });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(callsWith('PUT')).toHaveLength(1));
    const [url, init] = callsWith('PUT')[0]!;
    expect(url).toBe('/api/series/5/suwayomi/link');
    expect(JSON.parse(init.body as string)).toEqual({
      sourceId: 's1',
      sourceName: 'MangaPlus',
      mangaId: 77,
      mangaTitle: 'Berserk',
      mangaUrl: '/manga/77',
      thumbnailUrl: null,
      chapterCount: 364,
      switchToChapters: true,
      ownedThroughChapter: 60,
    });
  });

  it('broken: shows the reason and Re-link', async () => {
    setup({ link: { ...link, status: 'broken', brokenReason: 'Manga removed from source' } });
    expect(await screen.findByText(/Manga removed from source/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Re-link' }));
    expect(await screen.findByText('Link to a Suwayomi manga')).toBeTruthy();
  });

  it('chapter series with ownedThroughChapter: shows coverage and PATCHes edits', async () => {
    setup({ link }, { ...baseSeries, granularity: 'chapter', ownedThroughChapter: 40 });
    expect(await screen.findByText(/covered by volume files/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Owned through chapter'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsWith('PATCH')).toHaveLength(1));
    expect(callsWith('PATCH')[0]![0]).toBe('/api/series/5');
    expect(JSON.parse(callsWith('PATCH')[0]![1].body as string)).toEqual({
      ownedThroughChapter: 60,
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Owned through chapter'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsWith('PATCH')).toHaveLength(2));
    expect(JSON.parse(callsWith('PATCH')[1]![1].body as string)).toEqual({
      ownedThroughChapter: null,
    });
  });

  it('chapter series with no cutoff still offers a Set action that PATCHes', async () => {
    setup({ link }, { ...baseSeries, granularity: 'chapter', ownedThroughChapter: null });
    expect(await screen.findByText('No chapters marked as covered by volume files')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    fireEvent.change(screen.getByLabelText('Owned through chapter'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsWith('PATCH')).toHaveLength(1));
    expect(JSON.parse(callsWith('PATCH')[0]![1].body as string)).toEqual({
      ownedThroughChapter: 12,
    });
  });

  it('volume series never shows the cutoff editor', async () => {
    setup({ link });
    await screen.findByText('Linked');
    expect(screen.queryByRole('button', { name: 'Set' })).toBeNull();
  });
});
