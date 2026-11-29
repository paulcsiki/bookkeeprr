/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { DiscoverResult } from '@/server/discover/search';
import { apiFetch } from '@/lib/api-fetch';

const push = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/suwayomi/SuwayomiThumb', () => ({ SuwayomiThumb: () => null }));
vi.mock('@/components/suwayomi/SuwayomiAddFlow', () => ({ SuwayomiAddFlow: () => null }));
let sheetCreatedId: number | undefined = 42;
vi.mock('@/components/add/ConfigureSheet', () => ({
  ConfigureSheet: ({ onAdded }: { onAdded?: (id?: number) => void }) => (
    <button onClick={() => onAdded?.(sheetCreatedId)}>sheet-finish</button>
  ),
}));

import { DiscoverDetailDialog } from '@/app/(app)/discover/DiscoverDetailDialog';

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

const RESULT = {
  contentType: 'ebook',
  sourceId: 'ol:1',
  title: 'Dune',
  coverUrl: null,
  source: 'openlibrary',
  detail: '',
  inLib: false,
  inLibSeriesId: null,
} as unknown as DiscoverResult;

function route(postBody: unknown): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
    if (url === '/api/readarr/v1/rootfolder') return json([{ id: 1, path: '/media' }]);
    if (url === '/api/series' && init?.method === 'POST') return json(postBody, 201);
    if (String(url).startsWith('/api/series/42'))
      return json({
        id: 42,
        contentType: 'ebook',
        granularity: 'volume',
        volumes: 1,
        downloaded: 0,
      });
    return json({}, 404);
  });
}

function renderDialog(onOpenChange = vi.fn()): ReturnType<typeof vi.fn> {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DiscoverDetailDialog result={RESULT} open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return onOpenChange;
}

async function clickAdd(): Promise<void> {
  await waitFor(() => expect(mockFetch).toHaveBeenCalledWith('/api/quality-profiles'));
  await new Promise((r) => setTimeout(r, 20));
  fireEvent.click(await screen.findByRole('button', { name: /^Add$/ }));
}

describe('Discover detail add leads to the new series', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sheetCreatedId = 42;
  });
  afterEach(cleanup);

  it('quick add toast routes to /library/{id} and closes the dialog first', async () => {
    route({ id: 42 });
    const onOpenChange = renderDialog();
    await clickAdd();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[1].action.label).toBe('View series');
    call[1].action.onClick();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(push).toHaveBeenCalledWith('/library/42');
  });

  it('quick add without a created id shows no action', async () => {
    route({});
    renderDialog();
    await clickAdd();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[1]?.action).toBeUndefined();
  });

  it('after a configured add, the footer links to the created series', async () => {
    route({ id: 42 });
    renderDialog();
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith('/api/quality-profiles'));
    // open the configure sheet via the split menu is covered elsewhere; drive onAdded directly
    fireEvent.click(await screen.findByRole('button', { name: /more add options|add options/i }));
    fireEvent.click(await screen.findByText(/Add & configure/i));
    fireEvent.click(await screen.findByText('sheet-finish'));
    const link = await screen.findByRole('link', { name: /Open in library/ });
    expect(link.getAttribute('href')).toBe('/library/42');
  });

  it('a configured add without an id never renders a broken link', async () => {
    sheetCreatedId = undefined;
    route({ id: 42 });
    renderDialog();
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith('/api/quality-profiles'));
    fireEvent.click(await screen.findByRole('button', { name: /more add options|add options/i }));
    fireEvent.click(await screen.findByText(/Add & configure/i));
    fireEvent.click(await screen.findByText('sheet-finish'));
    await screen.findAllByText('In library');
    expect(document.querySelector('a[href*="null"]')).toBeNull();
  });
});
