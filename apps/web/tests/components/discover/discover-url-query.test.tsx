/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DiscoverClient } from '@/app/(app)/discover/DiscoverClient';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('q=berserk'),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Discover ?q= deep link', () => {
  it('fills the box and runs the search on arrival', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const u = url.toString();
      if (u.includes('/api/discover/search')) {
        return new Response(JSON.stringify({ results: [], tookMs: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ sources: [], rows: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <DiscoverClient />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes('/api/discover/search?q=berserk')),
      ).toBe(true),
    );
    expect((screen.getByPlaceholderText(/AniList/) as HTMLInputElement).value).toBe('berserk');
  });
});
