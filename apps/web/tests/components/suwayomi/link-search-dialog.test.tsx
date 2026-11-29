/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LinkSearchDialog } from '@/components/suwayomi/LinkSearchDialog';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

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
const SOURCES = [
  { id: '11', displayName: 'Alpha', lang: 'en', isNsfw: false },
  { id: '22', displayName: 'Beta', lang: 'en', isNsfw: false },
];
const RESULT = { mangaId: 9, title: 'Found It', url: '/manga/9', thumbnailUrl: null };

function route(searchResults: unknown[]): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/settings/suwayomi') return json(SETTINGS);
    if (url === '/api/settings/suwayomi/sources') return json({ sources: SOURCES });
    if (url.startsWith('/api/series/5/suwayomi/search')) return json({ results: searchResults });
    if (url === '/api/series/5/suwayomi/link' && init?.method === 'PUT')
      return json({ link: { id: 1 }, needsGranularityChoice: false });
    return json({}, 404);
  });
}

function renderDialog(onPicked = vi.fn(), open = true): ReturnType<typeof vi.fn> {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <LinkSearchDialog
        open={open}
        seriesId={5}
        seriesTitle="My Series"
        onPicked={onPicked}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return onPicked;
}

describe('LinkSearchDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Radix Select needs these in jsdom.
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.setPointerCapture = () => undefined;
    Element.prototype.releasePointerCapture = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });

  it('lists preferred sources first, then the other installed ones', async () => {
    route([]);
    renderDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(trigger.textContent).toContain('Beta'));
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Beta', 'Alpha']);
  });

  it('searches with the encoded source and query, and shows the empty state', async () => {
    route([]);
    renderDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(trigger.textContent).toContain('Beta'));
    fireEvent.change(screen.getByLabelText('Search text'), { target: { value: 'a b&c' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText('No results on this source');
    const urls = mockFetch.mock.calls.map((c) => c[0] as string);
    expect(urls).toContain('/api/series/5/suwayomi/search?sourceId=22&q=a%20b%26c');
  });

  it('picking a result PUTs the manual link', async () => {
    route([RESULT]);
    const onPicked = renderDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(trigger.textContent).toContain('Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Found It/ }));
    await waitFor(() => expect(onPicked).toHaveBeenCalledWith({ id: 1 }));
    const put = mockFetch.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PUT',
    );
    expect(JSON.parse((put![1] as RequestInit).body as string)).toEqual({
      sourceId: '22',
      sourceName: 'Beta',
      mangaId: 9,
      mangaTitle: 'Found It',
      mangaUrl: '/manga/9',
      thumbnailUrl: null,
    });
  });

  it('makes no requests while closed', async () => {
    route([]);
    renderDialog(vi.fn(), false);
    await new Promise((r) => setTimeout(r, 50));
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('clears results when the source changes', async () => {
    route([RESULT]);
    renderDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(trigger.textContent).toContain('Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByRole('button', { name: /Found It/ });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Alpha' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Found It/ })).toBeNull());
  });

  it('discards a late search response from a source that is no longer selected', async () => {
    let finishAlpha: (r: Response) => void = () => undefined;
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/settings/suwayomi') return json(SETTINGS);
      if (url === '/api/settings/suwayomi/sources') return json({ sources: SOURCES });
      if (url.startsWith('/api/series/5/suwayomi/search?sourceId=22'))
        return new Promise<Response>((r) => {
          finishAlpha = r;
        });
      return json({}, 404);
    });
    renderDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(trigger.textContent).toContain('Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(mockFetch.mock.calls.some((c) => String(c[0]).includes('/search?sourceId=22'))).toBe(
        true,
      ),
    );
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Alpha' }));
    finishAlpha(json({ results: [RESULT] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: /Found It/ })).toBeNull();
  });
});
