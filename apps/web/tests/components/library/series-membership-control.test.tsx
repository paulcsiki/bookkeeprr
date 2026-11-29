/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { SeriesMembershipControl } from '@/app/(app)/library/[id]/tabs/SeriesMembershipControl';
import { apiFetch } from '@/lib/api-fetch';
import type { BookSeriesRow, SeriesRow } from '@/server/db/schema';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const series = { id: 9, contentType: 'ebook' } as unknown as SeriesRow;
const current = { id: 1, name: 'Saga A', memberCount: 2 } as unknown as BookSeriesRow & {
  memberCount: number;
};
const list = {
  bookSeries: [
    { id: 1, name: 'Saga A', memberCount: 2 },
    { id: 2, name: 'Saga B', memberCount: 4 },
  ],
};

function renderControl(): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SeriesMembershipControl series={series} initialBookSeries={current} />
    </QueryClientProvider>,
  );
}

describe('SeriesMembershipControl errors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Radix Select needs these in jsdom.
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.setPointerCapture = () => undefined;
    Element.prototype.releasePointerCapture = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });

  it('shows the server message (403 `{ message }`) when assigning fails', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json({ message: 'Admin access required' }, 403);
      if (url.startsWith('/api/book-series?')) return json(list);
      return json({}, 404);
    });
    renderControl();
    const trigger = await screen.findByRole('combobox', { name: 'Collection' });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /Saga B/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Admin access required'));
  });

  it('shows the server message (403 `{ message }`) when removing fails', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return json({ message: 'Admin access required' }, 403);
      return json(list);
    });
    renderControl();
    const remove = await screen.findByRole('button', { name: 'Remove from collection' });
    await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(remove);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Admin access required'));
  });

  it('still shows `{ error }` bodies and falls back to the status when the body is empty', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json({ error: 'content type mismatch' }, 422);
      if (init?.method === 'DELETE') return new Response('', { status: 502 });
      return json(list);
    });
    renderControl();
    const trigger = await screen.findByRole('combobox', { name: 'Collection' });
    await waitFor(() => expect(trigger.textContent).toContain('Saga A'));
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /Saga B/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('content type mismatch'));
    const remove = screen.getByRole('button', { name: 'Remove from collection' });
    await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(remove);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Could not remove from collection (HTTP 502)'),
    );
  });

  it('names the collection the title was moved out of', async () => {
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json({ id: 2, moved: [{ fromBookSeriesId: 1 }] });
      return json(list);
    });
    renderControl();
    const trigger = await screen.findByRole('combobox', { name: 'Collection' });
    await waitFor(() => expect(trigger.textContent).toContain('Saga A'));
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /Saga B/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Moved from Saga A'));
  });
});
