/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DiscoverClient } from '@/app/(app)/discover/DiscoverClient';

// A fresh URLSearchParams per render, like Next's hook returns.
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('q=berserk'),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const RESULTS = [
  {
    contentType: 'manga',
    sourceId: 'anilist:1',
    title: 'Berserk',
    year: 1989,
    author: 'Kentaro Miura',
    isbn: null,
    coverUrl: null,
    source: 'anilist',
    inLib: false,
  },
  {
    contentType: 'light_novel',
    sourceId: 'anilist:2',
    title: 'Berserk Novel',
    year: 2000,
    author: 'Someone',
    isbn: null,
    coverUrl: null,
    source: 'anilist',
    inLib: false,
  },
];

const TYPE_KEY = 'bookkeeprr.discover.type';

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(TYPE_KEY, JSON.stringify('comic'));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Discover ?q= deep link does not loop', () => {
  it('searches once, keeps chips switchable and typing, and leaves the saved type alone', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/api/discover/search')) return json({ results: RESULTS, tookMs: 1 });
      return json({ sources: [], rows: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <DiscoverClient />
      </QueryClientProvider>,
    );

    const searchCalls = () =>
      fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/discover/search'));

    await waitFor(() => expect(screen.getAllByText(/Berserk Novel/).length).toBeGreaterThan(0));
    // Let any re-render loop play out.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(searchCalls()).toHaveLength(1);
    expect(String(searchCalls()[0]![0])).not.toContain('contentType=');

    // The deep link is a session override: the saved type is untouched.
    expect(window.localStorage.getItem(TYPE_KEY)).toBe(JSON.stringify('comic'));

    // Typing in the box is not reset by a re-run of the deep-link effect.
    const input = screen.getByPlaceholderText(/AniList/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'guts' } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(input.value).toBe('guts');

    // A type chip switches the type (and that explicit pick is remembered).
    const group = screen.getByRole('group', { name: /Filter by content type/ });
    fireEvent.click(within(group).getByRole('button', { name: /Manga/ }));
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: /Filter by content type/ }))
          .getByRole('button', { name: /Manga/ })
          .getAttribute('aria-pressed'),
      ).toBe('true'),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(
      within(screen.getByRole('group', { name: /Filter by content type/ }))
        .getByRole('button', { name: /Manga/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(window.localStorage.getItem(TYPE_KEY)).toBe(JSON.stringify('manga'));
  });
});
