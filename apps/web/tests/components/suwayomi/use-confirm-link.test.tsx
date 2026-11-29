/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useConfirmLink } from '@/components/suwayomi/useConfirmLink';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function Harness({ onDone }: { onDone: () => void }): React.JSX.Element {
  const { confirm, dialog, pending } = useConfirmLink({ onDone });
  return (
    <div>
      <button onClick={() => void confirm(5, 7)} disabled={pending}>
        go
      </button>
      {dialog}
    </div>
  );
}

function renderHarness(onDone: () => void): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Harness onDone={onDone} />
    </QueryClientProvider>,
  );
}

describe('useConfirmLink', () => {
  beforeEach(() => vi.clearAllMocks());

  it('on needs-granularity-choice opens the dialog and re-sends the choice', async () => {
    mockFetch
      .mockResolvedValueOnce(json({ error: 'needs-granularity-choice', ownedVolumeFiles: 2 }, 409))
      .mockResolvedValueOnce(json({ link: {}, needsGranularityChoice: false }));
    const onDone = vi.fn();
    renderHarness(onDone);
    fireEvent.click(screen.getByText('go'));

    const input = await screen.findByLabelText('Your volumes cover up to which chapter?');
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chapters' }));

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('/api/suwayomi/links/5/confirm');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      mangaId: 7,
      switchToChapters: true,
      ownedThroughChapter: 40,
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('on proposal-changed toasts and calls onDone', async () => {
    mockFetch.mockResolvedValueOnce(json({ error: 'proposal-changed' }, 409));
    const onDone = vi.fn();
    renderHarness(onDone);
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith('This proposal changed, refreshed the list');
  });
});
