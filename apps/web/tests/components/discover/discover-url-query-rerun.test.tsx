/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DiscoverClient } from '@/app/(app)/discover/DiscoverClient';

// A mutable URL: `router.replace` rewrites it, like Next does.
let qs = 'q=berserk';
const replace = vi.fn((href: string) => {
  qs = href.includes('?') ? href.slice(href.indexOf('?') + 1) : '';
});
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(qs),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace }),
}));

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockClear();
  qs = 'q=berserk';
});

describe('Discover ?q= re-runs', () => {
  it('Clear drops ?q= and the same palette query searches again', async () => {
    const searches: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes('/api/discover/search')) {
          searches.push(u);
          return json({ results: [], tookMs: 1 });
        }
        return json({ sources: [], rows: [] });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const tree = (): React.JSX.Element => (
      <QueryClientProvider client={qc}>
        <DiscoverClient />
      </QueryClientProvider>
    );
    const { rerender } = render(tree());
    await waitFor(() => expect(searches.length).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0]![0]).not.toContain('q=');
    rerender(tree());
    expect((screen.getByPlaceholderText(/AniList/) as HTMLInputElement).value).toBe('');

    // The palette runs the same query again.
    qc.clear();
    qs = 'q=berserk';
    await act(async () => {
      rerender(tree());
    });
    await waitFor(() => expect(searches.length).toBe(2));
    expect((screen.getByPlaceholderText(/AniList/) as HTMLInputElement).value).toBe('berserk');
  });
});
