/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ComicAddSheet } from '@/app/(app)/add/ComicAddSheet';
import { EbookSingleSheet } from '@/app/(app)/add/ebook/EbookSingleSheet';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

let posted: Record<string, unknown> | null = null;

function renderWithQuery(ui: React.ReactElement): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  posted = null;
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
    if (url.startsWith('/api/library/destination')) return json({ dir: '/data/comics' });
    if (url === '/api/series' && init?.method === 'POST') {
      posted = JSON.parse(String(init.body)) as Record<string, unknown>;
      return json({ id: 9 }, 201);
    }
    return json({}, 404);
  });
});
afterEach(() => cleanup());

describe('add sheets: monitoring choice and destination preview', () => {
  it('comic sheet sends the chosen monitoring and offers all four modes', async () => {
    renderWithQuery(
      <ComicAddSheet
        hit={{
          comicvineId: 1,
          name: 'Saga',
          publisher: 'Image',
          startYear: 2012,
          issueCount: 60,
          coverUrl: null,
          description: null,
        }}
        onClose={() => undefined}
      />,
    );
    fireEvent.click(await screen.findByRole('combobox', { name: 'Monitoring' }));
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(['All', 'Missing only', 'Future only', 'None']);
    fireEvent.click(screen.getByRole('option', { name: 'Future only' }));
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: /Add to library/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: /Add to library/ }));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted!.monitoring).toBe('future');
    // The server decides where files go: no root path is sent, a preview is shown.
    expect(posted).not.toHaveProperty('rootPath');
    expect(screen.getByTestId('library-destination').textContent).toContain('/data/comics/');
  });

  it('ebook sheet offers only All / None', async () => {
    renderWithQuery(
      <EbookSingleSheet
        hit={{
          olid: 'OL1W',
          title: 'Dune',
          author: 'Frank Herbert',
          firstPublishYear: 1965,
          isbn: null,
          coverUrl: null,
          description: null,
        }}
        onClose={() => undefined}
      />,
    );
    fireEvent.click(await screen.findByRole('combobox', { name: 'Monitoring' }));
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(['All', 'None']);
  });
});
