/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PendingLinksList } from '@/app/(app)/settings/suwayomi/links/PendingLinksList';
import { PendingLinksBanner } from '@/components/suwayomi/PendingLinksBanner';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/components/suwayomi/LinkSearchDialog', () => ({
  LinkSearchDialog: ({ open, seriesId }: { open: boolean; seriesId: number }) =>
    open ? <div data-testid="search-dialog">search {seriesId}</div> : null,
}));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function item(id: number, status: 'proposed' | 'broken' | 'confirmed', extra: object = {}): object {
  return {
    id,
    seriesId: id,
    sourceId: 's1',
    sourceName: 'MangaSource',
    mangaId: 100 + id,
    mangaTitle: `Manga ${id}`,
    mangaUrl: '/m',
    thumbnailUrl: null,
    chapterCount: 42,
    status,
    score: 0.87,
    brokenReason: null,
    createdAt: '2026-01-01',
    confirmedAt: null,
    lastCheckedAt: null,
    series: {
      id,
      title: `Series ${id}`,
      contentType: 'manga',
      granularity: 'chapter',
      coverUrl: null,
    },
    needsGranularityChoice: false,
    ...extra,
  };
}

let proposed: object[];
let broken: object[];
let confirmed: object[];
let unlinked: object[];

function route(url: string, init?: RequestInit): Promise<Response> {
  if (url.startsWith('/api/suwayomi/links?status=proposed'))
    return Promise.resolve(json({ links: proposed }));
  if (url.startsWith('/api/suwayomi/links?status=broken'))
    return Promise.resolve(json({ links: broken }));
  if (url.startsWith('/api/suwayomi/links?status=confirmed'))
    return Promise.resolve(json({ links: confirmed }));
  if (url === '/api/suwayomi/unlinked') return Promise.resolve(json({ series: unlinked }));
  if (init?.method === 'POST')
    return Promise.resolve(json({ link: {}, needsGranularityChoice: false }));
  return Promise.resolve(json({}, 404));
}

function wrap(ui: React.JSX.Element): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('PendingLinksList', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    proposed = [item(1, 'proposed')];
    broken = [item(2, 'broken', { brokenReason: 'Manga removed from source' })];
    confirmed = [];
    unlinked = [];
    mockFetch.mockImplementation(route);
  });

  // Regression for the live bug: rows lost the title, cover and match score
  // because the covers were sized on the `.cv` element itself.
  it('each row shows both titles, sized covers and the match score', async () => {
    proposed = [
      item(1, 'proposed', {
        thumbnailUrl: '/api/v1/manga/101/thumbnail',
        matchReason: 'Same title, chapter count lines up',
        series: {
          id: 1,
          title: 'Series 1',
          contentType: 'manga',
          granularity: 'chapter',
          coverUrl: '/api/img?u=x',
        },
      }),
    ];
    wrap(<PendingLinksList configured />);
    const row = within(await screen.findByTestId('link-row-1'));
    expect(row.getByRole('link', { name: 'Series 1' })).toBeTruthy();
    expect(row.getByTitle('Manga 1').textContent).toBe('Manga 1');
    expect(row.getByText('87% match')).toBeTruthy();
    expect(row.getByText('Same title, chapter count lines up')).toBeTruthy();
    const imgs = row.getAllByRole('img').map((i) => i.getAttribute('src'));
    expect(imgs).toContain('/api/img?u=x');
    expect(imgs).toContain('/api/suwayomi/thumbnail?u=%2Fapi%2Fv1%2Fmanga%2F101%2Fthumbnail');
    for (const cv of screen.getByTestId('link-row-1').querySelectorAll<HTMLElement>('.cv')) {
      expect(cv.className).not.toMatch(/\b(h|w)-/);
      expect(cv.parentElement!.className).toMatch(/relative/);
    }
  });

  it('renders proposed and broken rows', async () => {
    wrap(<PendingLinksList configured />);
    expect(await screen.findByRole('link', { name: 'Series 1' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Needs review 2' })).toBeTruthy();
    expect(screen.getAllByText('Manga 1').length).toBeGreaterThan(0);
    expect(screen.getAllByText('87% match').length).toBe(1);
    expect(screen.getByText('Broken')).toBeTruthy();
    expect(screen.getAllByText('MangaSource').length).toBe(2);
    expect(screen.getByRole('link', { name: 'Series 1' }).getAttribute('href')).toBe('/library/1');
  });

  it('Confirm sends the confirm POST', async () => {
    wrap(<PendingLinksList configured />);
    await screen.findByRole('link', { name: 'Series 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => {
      const call = mockFetch.mock.calls.find((c) => String(c[0]).endsWith('/confirm'));
      expect(call).toBeTruthy();
      expect(call![0]).toBe('/api/suwayomi/links/1/confirm');
      expect(JSON.parse((call![1] as RequestInit).body as string)).toEqual({ mangaId: 101 });
    });
  });

  it('Reject posts and removes the row after refetch', async () => {
    wrap(<PendingLinksList configured />);
    await screen.findByRole('link', { name: 'Series 1' });
    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/reject')) {
        proposed = [];
        return Promise.resolve(json({ link: {} }));
      }
      return route(url, init);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Series 1' })).toBeNull());
    expect(
      mockFetch.mock.calls.some(
        (c) => c[0] === '/api/suwayomi/links/1/reject' && (c[1] as RequestInit).method === 'POST',
      ),
    ).toBe(true);
  });

  it('after a proposal-changed 409 refetches and drops the stale row', async () => {
    wrap(<PendingLinksList configured />);
    await screen.findByRole('link', { name: 'Series 1' });
    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/confirm')) {
        proposed = [];
        return Promise.resolve(json({ error: 'proposal-changed' }, 409));
      }
      return route(url, init);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Series 1' })).toBeNull());
  });

  it('broken rows show the reason, Re-link and Try again', async () => {
    wrap(<PendingLinksList configured />);
    await screen.findByRole('link', { name: 'Series 2' });
    expect(screen.getByText('Manga removed from source')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Re-link' }));
    expect(screen.getByTestId('search-dialog').textContent).toBe('search 2');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(mockFetch.mock.calls.some((c) => c[0] === '/api/suwayomi/links/2/propose')).toBe(true),
    );
    expect(await screen.findByText('Looking for a match')).toBeTruthy();
  });

  it('shows the empty state', async () => {
    proposed = [];
    broken = [];
    wrap(<PendingLinksList configured />);
    expect(await screen.findByText('No links waiting for review.')).toBeTruthy();
  });

  it('when not configured shows setup link and never fetches', async () => {
    wrap(<PendingLinksList configured={false} />);
    expect(screen.getByText('Set up Suwayomi first')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Suwayomi settings/i }).getAttribute('href')).toBe(
      '/settings/download-clients#suwayomi',
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('PendingLinksList tabs and bulk confirm', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    proposed = [];
    broken = [];
    confirmed = [];
    unlinked = [];
    mockFetch.mockImplementation(route);
  });

  it('Confirm N confident confirms only confident proposals that need no granularity choice', async () => {
    proposed = [
      item(1, 'proposed', { score: 0.95 }),
      item(3, 'proposed', { score: 1, needsGranularityChoice: true }),
      item(4, 'proposed', { score: 0.5 }),
    ];
    wrap(<PendingLinksList configured />);
    fireEvent.click(await screen.findByRole('button', { name: /Confirm 1 confident/ }));
    await waitFor(() => {
      const posts = mockFetch.mock.calls.filter((c) => String(c[0]).endsWith('/confirm'));
      expect(posts.map((c) => c[0])).toEqual(['/api/suwayomi/links/1/confirm']);
      expect(JSON.parse((posts[0]![1] as RequestInit).body as string)).toEqual({ mangaId: 101 });
    });
  });

  it('Linked tab shows synced time and Unlink deletes the link', async () => {
    confirmed = [item(5, 'confirmed', { lastCheckedAt: new Date().toISOString() })];
    wrap(<PendingLinksList configured />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Linked 1' }));
    expect(await screen.findByRole('link', { name: 'Series 5' })).toBeTruthy();
    expect(screen.getByText(/synced/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unlink' }));
    await waitFor(() =>
      expect(
        mockFetch.mock.calls.some(
          (c) =>
            c[0] === '/api/series/5/suwayomi/link' && (c[1] as RequestInit)?.method === 'DELETE',
        ),
      ).toBe(true),
    );
  });

  it('Not linked tab lists series without a link and opens the search', async () => {
    unlinked = [
      {
        id: 6,
        title: 'Saga',
        contentType: 'comic',
        granularity: 'volume',
        coverUrl: null,
        rejected: true,
      },
    ];
    wrap(<PendingLinksList configured />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Not linked 1' }));
    expect(await screen.findByRole('link', { name: 'Saga' })).toBeTruthy();
    expect(screen.getByText(/Suggestion rejected/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Find a match' }));
    expect(screen.getByTestId('search-dialog').textContent).toBe('search 6');
  });

  it('a failing linked or not-linked list does not break the review tab', async () => {
    proposed = [item(1, 'proposed')];
    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('status=confirmed') || url === '/api/suwayomi/unlinked')
        return Promise.resolve(json({ error: 'boom' }, 500));
      return route(url, init);
    });
    wrap(<PendingLinksList configured />);
    expect(await screen.findByRole('link', { name: 'Series 1' })).toBeTruthy();
  });
});

describe('PendingLinksBanner', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockFetch.mockImplementation(route);
  });

  it('renders nothing at 0', async () => {
    proposed = [];
    broken = [];
    wrap(<PendingLinksBanner />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/need review/)).toBeNull();
  });

  it('shows the count and a Review link at 2', async () => {
    proposed = [item(1, 'proposed')];
    broken = [item(2, 'broken')];
    wrap(<PendingLinksBanner />);
    const sentence = (await screen.findByText(/Suwayomi links need review/)) as HTMLElement;
    expect(sentence.textContent).toBe('2 Suwayomi links need review');
    expect(sentence.className).not.toContain('font-mono');
    const count = screen.getByText('2');
    expect(count.className).toContain('font-mono');
    expect(screen.getByRole('link', { name: 'Review links' }).getAttribute('href')).toBe(
      '/settings/suwayomi/links',
    );
  });

  it('dismiss hides the banner', async () => {
    proposed = [item(1, 'proposed')];
    broken = [];
    wrap(<PendingLinksBanner />);
    await screen.findByText(/Suwayomi link needs review/);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/needs review/)).toBeNull();
  });

  it('renders nothing on error', async () => {
    mockFetch.mockImplementation(() => Promise.resolve(json({ error: 'boom' }, 500)));
    wrap(<PendingLinksBanner />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/need review/)).toBeNull();
  });
});
