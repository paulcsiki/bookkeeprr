// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type PropsWithChildren } from 'react';
import type { ReaderBookmark, ReaderManifest } from '@bookkeeprr/types';

// A tiny in-memory stand-in for the bookmark routes, so a "reload" (a fresh
// QueryClient + remount) reads back what the previous mount saved.
let store: ReaderBookmark[] = [];
let nextId = 1;
const calls: { method: string; url: string }[] = [];
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url });
    if (url.startsWith('/api/reader/bookmarks/')) {
      const parts = url.split('/');
      if (method === 'GET') return Response.json({ bookmarks: store });
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Omit<ReaderBookmark, 'id'>;
        const row: ReaderBookmark = {
          id: nextId++,
          readableKey: decodeURIComponent(parts[4]!),
          position: body.position,
          locator: body.locator ?? null,
          label: body.label,
          excerpt: body.excerpt ?? null,
          note: null,
          deviceName: body.deviceName ?? null,
          createdAt: new Date().toISOString(),
        };
        store.push(row);
        return Response.json(row, { status: 201 });
      }
      if (method === 'DELETE') {
        const id = Number(parts[5]);
        store = store.filter((b) => b.id !== id);
        return Response.json({ ok: true });
      }
    }
    return new Response('{}', { status: 200 });
  }),
}));

import { ComicsReader } from '@/components/reader/ComicsReader';

function manifest(over: Partial<ReaderManifest['progress']> = {}): ReaderManifest {
  return {
    readableKey: 'page:file:42',
    contentType: 'manga',
    reader: 'comics',
    format: 'cbz',
    title: 'Vinland Saga',
    seriesId: 7,
    volumeId: 3,
    pageCount: 6,
    progress: {
      readableKey: 'page:file:42',
      position: 0,
      locator: null,
      finished: false,
      restartedFromFinish: false,
      ...over,
    },
  };
}

function Wrapper({ children }: PropsWithChildren) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function visiblePages(): string[] {
  return screen
    .getAllByTestId('comics-page-slot')
    .map((slot) => slot.querySelector('img')?.getAttribute('alt') ?? '');
}

beforeEach(() => {
  cleanup();
  store = [];
  nextId = 1;
  calls.length = 0;
  window.localStorage.clear();
});

// Regression (bug: gap between the two pages in two-page spread mode).
describe('ComicsReader two-page spread', () => {
  it('shows the cover alone, then facing pairs that meet at the gutter', () => {
    render(
      <Wrapper>
        <ComicsReader manifest={manifest()} initialDir="ltr" initialSpread="double" />
      </Wrapper>,
    );
    expect(visiblePages()).toEqual(['Page 1']);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(visiblePages()).toEqual(['Page 2', 'Page 3']);
    const slots = screen.getAllByTestId('comics-page-slot');
    // Left page hugs the gutter (right edge), right page hugs it from the left.
    expect(slots.map((s) => s.getAttribute('data-justify'))).toEqual(['flex-end', 'flex-start']);
    expect(slots.map((s) => s.style.justifyContent)).toEqual(['flex-end', 'flex-start']);
    // No flex gap between the pages.
    expect(screen.getByTestId('comics-spread').className).not.toMatch(/\bgap-/);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(visiblePages()).toEqual(['Page 4', 'Page 5']);
  });

  it('puts the later page on the left when reading right to left', () => {
    render(
      <Wrapper>
        <ComicsReader
          manifest={manifest({ position: 0.2, locator: { page: 1 } })}
          initialDir="rtl"
          initialSpread="double"
        />
      </Wrapper>,
    );
    expect(visiblePages()).toEqual(['Page 3', 'Page 2']);
  });

  it('reports finished when turning past the last spread', () => {
    const onFinished = vi.fn();
    render(
      <Wrapper>
        <ComicsReader
          manifest={manifest({ position: 1, locator: { page: 5 } })}
          initialDir="ltr"
          initialSpread="double"
          onFinished={onFinished}
        />
      </Wrapper>,
    );
    expect(visiblePages()).toEqual(['Page 6']);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});

// Regression (bug: bookmarks were not saved; the button only toggled local state).
describe('ComicsReader bookmarks', () => {
  it('saves a bookmark server-side and still shows it after a reload', async () => {
    const first = render(
      <Wrapper>
        <ComicsReader
          manifest={manifest({ position: 0.4, locator: { page: 2 } })}
          initialDir="ltr"
        />
      </Wrapper>,
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Bookmark this page'));
    });
    await waitFor(() => expect(store).toHaveLength(1));
    expect(store[0]).toMatchObject({ label: 'Page 3', locator: { page: 2 } });
    expect(calls.some((c) => c.method === 'POST')).toBe(true);
    first.unmount();

    // Reload: a fresh query cache must read the bookmark back from the server.
    render(
      <Wrapper>
        <ComicsReader
          manifest={manifest({ position: 0.4, locator: { page: 2 } })}
          initialDir="ltr"
        />
      </Wrapper>,
    );
    expect(await screen.findByLabelText('Remove bookmark')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Pages and bookmarks'));
    fireEvent.click(screen.getByRole('tab', { name: /Bookmarks/ }));
    const list = screen.getByTestId('bookmark-list');
    expect(within(list).getByText('Page 3')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Delete bookmark Page 3'));
    });
    await waitFor(() => expect(store).toHaveLength(0));
    expect(await screen.findByLabelText('Bookmark this page')).toBeTruthy();
  });

  it('jumps to a bookmarked page from the panel', async () => {
    store = [
      {
        id: 9,
        readableKey: 'page:file:42',
        position: 0.8,
        locator: { page: 4 },
        label: 'Page 5',
        excerpt: null,
        note: null,
        deviceName: null,
        createdAt: new Date().toISOString(),
      },
    ];
    render(
      <Wrapper>
        <ComicsReader manifest={manifest()} initialDir="ltr" />
      </Wrapper>,
    );
    fireEvent.click(screen.getByLabelText('Pages and bookmarks'));
    fireEvent.click(screen.getByRole('tab', { name: /Bookmarks/ }));
    fireEvent.click(await screen.findByText('Page 5'));
    expect(visiblePages()).toEqual(['Page 5']);
  });
});
