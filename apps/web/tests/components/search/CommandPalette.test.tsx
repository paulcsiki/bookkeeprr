/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SearchTrigger } from '@/components/shell/SearchTrigger';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }),
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const SEARCH_BODY = {
  query: 'solo',
  series: [
    {
      id: 1,
      title: 'Solo Leveling',
      contentType: 'manga',
      coverUrl: null,
      author: 'Chugong',
      matchedField: 'title',
      matchedText: 'Solo Leveling',
      owned: 18,
      total: 18,
      groupId: null,
      groupName: null,
      progressPercent: 34,
      resume: { readableKey: 'page:file:42', position: 0.34 },
    },
    {
      id: 2,
      title: 'Solo Leveling',
      contentType: 'light_novel',
      coverUrl: null,
      author: 'Chugong',
      matchedField: 'title',
      matchedText: 'Solo Leveling',
      owned: 8,
      total: 8,
      groupId: 5,
      groupName: 'Book club',
      progressPercent: null,
      resume: null,
    },
  ],
  collections: [],
  groups: [],
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  push.mockReset();
  window.localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/library/search')) {
      const q = new URL(url, 'http://x').searchParams.get('q') ?? '';
      if (q === 'solo') return json(SEARCH_BODY);
      return json({ query: q, series: [], collections: [], groups: [] });
    }
    if (url.startsWith('/api/reader/progress')) {
      return json({
        items: [
          {
            readableKey: 'page:file:9',
            seriesId: 3,
            volumeId: null,
            libraryFileId: 9,
            contentType: 'manga',
            position: 0.5,
            finished: false,
            title: 'Vinland Saga',
            coverUrl: null,
          },
        ],
      });
    }
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderTrigger(): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SearchTrigger />
    </QueryClientProvider>,
  );
}

function input(): HTMLInputElement {
  return screen.getByRole('combobox', { name: 'Search your library' }) as HTMLInputElement;
}

describe('global search palette', () => {
  it('opens from the top-bar button and from Ctrl+K', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.keyDown(window, { key: 'K', metaKey: true });
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('shows Continue, Jump to and Actions before anything is typed', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    expect(await screen.findByRole('group', { name: 'Continue' })).toBeTruthy();
    expect((await screen.findAllByText('Vinland Saga')).length).toBeGreaterThan(0);
    expect(screen.getByRole('group', { name: 'Jump to' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Actions' })).toBeTruthy();
  });

  it('searches, highlights, tracks aria-activedescendant and continues reading on Enter', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    fireEvent.change(input(), { target: { value: 'solo' } });
    expect(await screen.findByText('2 in your library')).toBeTruthy();
    const options = screen.getAllByRole('option');
    expect(options[0]!.getAttribute('aria-selected')).toBe('true');
    expect(input().getAttribute('aria-activedescendant')).toBe(options[0]!.id);
    expect(options[0]!.textContent).toContain('34% read');
    expect(options[1]!.textContent).toContain('Book club');
    expect(options.at(-1)!.textContent).toContain('Search Discover for "solo"');

    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input().getAttribute('aria-activedescendant')).toBe(
      screen.getAllByRole('option')[1]!.id,
    );
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/read/f/42');
    expect(JSON.parse(window.localStorage.getItem('bookkeeprr.search.recent')!)).toEqual(['solo']);
  });

  it('opens a series that is not in progress', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    fireEvent.change(input(), { target: { value: 'solo' } });
    await screen.findByText('2 in your library');
    fireEvent.click(screen.getAllByRole('option')[1]!);
    expect(push).toHaveBeenCalledWith('/library/2');
  });

  it('cycles filters with Tab', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    fireEvent.change(input(), { target: { value: 'naming' } });
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(input(), { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Series' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.keyDown(input(), { key: 'Tab', shiftKey: true });
    fireEvent.keyDown(input(), { key: 'Tab', shiftKey: true });
    expect(
      screen.getByRole('button', { name: 'Pages & actions' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await waitFor(() =>
      expect(
        screen.getAllByRole('option').some((o) => o.textContent?.includes('Settings · Naming')),
      ).toBe(true),
    );
  });

  it('keeps focus in the input on Shift+Tab so filters cycle backwards', async () => {
    // Regression: the dialog's focus trap moved focus off the input on Shift+Tab
    // (the input is its first tabbable), so the next Shift+Tab never reached the
    // filter handler.
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    fireEvent.change(input(), { target: { value: 'naming' } });
    input().focus();
    fireEvent.keyDown(input(), { key: 'Tab' });
    expect(document.activeElement).toBe(input());
    fireEvent.keyDown(input(), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(input());
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(input());
    expect(
      screen.getByRole('button', { name: 'Pages & actions' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('shows the empty state and hands off to Discover', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    fireEvent.change(input(), { target: { value: 'berserk' } });
    expect(await screen.findByText(/Nothing in your library matches/)).toBeTruthy();
    expect(screen.getByText('0 in your library')).toBeTruthy();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/discover?q=berserk');
  });

  it('Esc clears the query first, then closes', async () => {
    renderTrigger();
    fireEvent.click(screen.getByRole('button', { name: 'Search your library' }));
    fireEvent.change(input(), { target: { value: 'solo' } });
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Escape' });
    });
    expect(input().value).toBe('');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
