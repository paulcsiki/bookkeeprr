/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { toastSuccess } = vi.hoisted(() => ({ toastSuccess: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: toastSuccess } }));

import { ManualGrabDialog } from '@/components/search/ManualGrabDialog';

describe('ManualGrabDialog', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('a manual grab invalidates the live acquisition tiles', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 1 }), { status: 200 })),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const inv = vi.spyOn(qc, 'invalidateQueries');
    render(
      <QueryClientProvider client={qc}>
        <ManualGrabDialog seriesId={7} open onOpenChange={() => undefined} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/magnet/i), {
      target: { value: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /add/i }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    expect(inv).toHaveBeenCalledWith({ queryKey: ['series-acquisition', 7] });
  });
});
