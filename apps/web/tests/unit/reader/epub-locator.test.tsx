// @vitest-environment jsdom
/**
 * EPUB locator + navigation regressions:
 *  - scroll mode Next on the last chapter must scroll, and only finish the book
 *    once the chapter is scrolled to the bottom;
 *  - the stored locator stays mobile-safe: `pageInItem` is always an integer
 *    page index, and scroll mode keeps its 0..1 offset in `scrollFrac`;
 *  - a paged-mode bookmark jump lands on the bookmarked page with the right
 *    book position.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type PropsWithChildren } from 'react';
import type { ReaderBookmark, ReaderLocator, ReaderManifest } from '@bookkeeprr/types';

let store: ReaderBookmark[] = [];
let nextId = 1;
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url.startsWith('/api/reader/bookmarks/')) {
      if (method === 'GET') return Response.json({ bookmarks: store });
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Omit<ReaderBookmark, 'id'>;
        const row: ReaderBookmark = {
          id: nextId++,
          readableKey: 'page:file:7',
          position: body.position,
          locator: body.locator ?? null,
          label: body.label,
          excerpt: null,
          note: null,
          deviceName: null,
          createdAt: new Date().toISOString(),
        };
        store.push(row);
        return Response.json(row, { status: 201 });
      }
    }
    return new Response('{}', { status: 200 });
  }),
}));

import { TextReader } from '@/components/reader/TextReader';
import { rewriteEpubSubresources } from '@/components/reader/EpubIframe';

function manifest(locator: ReaderLocator = null, position = 0): ReaderManifest {
  return {
    readableKey: 'page:file:7',
    contentType: 'ebook',
    reader: 'text',
    format: 'epub',
    title: 'An EPUB',
    author: 'A. Writer',
    seriesId: 1,
    volumeId: null,
    opfDir: 'OEBPS',
    spine: [
      { idx: 0, href: 'ch1.xhtml' },
      { idx: 1, href: 'ch2.xhtml' },
    ],
    toc: [],
    progress: {
      readableKey: 'page:file:7',
      position,
      locator,
      finished: false,
      restartedFromFinish: false,
    },
  };
}

function Wrapper({ children }: PropsWithChildren) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function setPageMode(mode: 'paged' | 'scroll') {
  window.localStorage.setItem(
    'bookkeeprr-reader-settings:text',
    JSON.stringify({ pageMode: mode }),
  );
}

/** jsdom leaves the unloaded iframe document empty: give it a real one. */
function iframeDoc(iframe: HTMLIFrameElement): Document {
  const doc = iframe.contentDocument!;
  if (!doc.documentElement || !doc.body) {
    doc.open();
    doc.write('<!doctype html><html><head></head><body><p>Text</p></body></html>');
    doc.close();
  }
  return doc;
}

/** Give the iframe a scrollable document (1000px tall in a 200px frame) and load it. */
function loadScrollIframe(container: HTMLElement, scrollTop = 0) {
  const iframe = container.querySelector('iframe')!;
  const doc = iframeDoc(iframe);
  const el = (doc.scrollingElement ?? doc.documentElement) as HTMLElement;
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 1000 });
  Object.defineProperty(iframe, 'clientHeight', { configurable: true, value: 200 });
  el.scrollTop = scrollTop;
  fireEvent.load(iframe);
  return { iframe, el, win: iframe.contentWindow! };
}

/** Paged layout: a 400px wide frame and a spine item four columns wide. */
function loadPagedIframe(container: HTMLElement) {
  const iframe = container.querySelector('iframe')!;
  const host = iframe.parentElement!;
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 400 });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 600 });
  const body = iframeDoc(iframe).body;
  // 4 columns of 400 + 3 gaps of 56 + 48 padding.
  Object.defineProperty(body, 'scrollWidth', { configurable: true, value: 4 * 400 + 3 * 56 + 48 });
  fireEvent.load(iframe);
  return { iframe, body };
}

beforeEach(() => {
  cleanup();
  store = [];
  nextId = 1;
  window.localStorage.clear();
});

describe('EPUB scroll mode end of book', () => {
  it('Next on the last chapter scrolls instead of finishing while not at the bottom', () => {
    setPageMode('scroll');
    const onFinished = vi.fn();
    const { container } = render(
      <Wrapper>
        <TextReader
          manifest={manifest({ spineIdx: 1, pageInItem: 0 }, 0.5)}
          onFinished={onFinished}
        />
      </Wrapper>,
    );
    const { el } = loadScrollIframe(container);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onFinished).not.toHaveBeenCalled();
    expect(el.scrollTop).toBeGreaterThan(0);
  });

  it('Next at the bottom of the last chapter finishes the book', () => {
    setPageMode('scroll');
    const onFinished = vi.fn();
    const { container } = render(
      <Wrapper>
        <TextReader
          manifest={manifest({ spineIdx: 1, pageInItem: 0 }, 0.5)}
          onFinished={onFinished}
        />
      </Wrapper>,
    );
    const { el } = loadScrollIframe(container);
    el.scrollTop = 800;
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});

describe('EPUB locator format', () => {
  it('scroll mode does not read an integer pageInItem (mobile/paged) as a fraction', () => {
    setPageMode('scroll');
    const { container } = render(
      <Wrapper>
        <TextReader manifest={manifest({ spineIdx: 0, pageInItem: 3 }, 0.2)} />
      </Wrapper>,
    );
    const { el } = loadScrollIframe(container);
    expect(el.scrollTop).toBe(0);
  });

  it('scroll mode resumes from scrollFrac', () => {
    setPageMode('scroll');
    const { container } = render(
      <Wrapper>
        <TextReader manifest={manifest({ spineIdx: 0, pageInItem: 0, scrollFrac: 0.5 }, 0.25)} />
      </Wrapper>,
    );
    const { el } = loadScrollIframe(container);
    expect(el.scrollTop).toBe(400);
  });

  it('a scroll-mode bookmark keeps pageInItem an integer and the offset in scrollFrac', async () => {
    setPageMode('scroll');
    const { container } = render(
      <Wrapper>
        <TextReader manifest={manifest({ spineIdx: 1, pageInItem: 0 }, 0.5)} />
      </Wrapper>,
    );
    const { el, win } = loadScrollIframe(container);
    el.scrollTop = 400;
    fireEvent.scroll(win);
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Bookmark this spot'));
    });
    await waitFor(() => expect(store).toHaveLength(1));
    expect(store[0]!.locator).toEqual({ spineIdx: 1, pageInItem: 0, scrollFrac: 0.5 });
  });

  it('a paged-mode bookmark jump lands on the bookmarked page', async () => {
    setPageMode('paged');
    store = [
      {
        id: 4,
        readableKey: 'page:file:7',
        position: 0.75,
        locator: { spineIdx: 1, pageInItem: 2 },
        label: 'Chapter two',
        excerpt: null,
        note: null,
        deviceName: null,
        createdAt: new Date().toISOString(),
      },
    ];
    const { container } = render(
      <Wrapper>
        <TextReader manifest={manifest()} />
      </Wrapper>,
    );
    fireEvent.click(screen.getByLabelText('Contents and bookmarks'));
    fireEvent.click(screen.getByRole('tab', { name: /Bookmarks/ }));
    const list = await screen.findByTestId('bookmark-list');
    fireEvent.click(within(list).getByText('Chapter two'));
    const { body } = loadPagedIframe(container);
    expect(decodeURIComponent(container.querySelector('iframe')!.getAttribute('src')!)).toContain(
      'ch2.xhtml',
    );
    // One page steps a column: the 400px frame less 48px of padding, plus the 56px gap.
    // Placed via scrollLeft (not translateX, which leaves off-first pages blank in Safari).
    expect(body.style.transform).toBe('');
    expect(body.scrollLeft).toBe(2 * 408);
    // Spine item 2 of 2, page 3 of 4: (1 + 2/4) / 2 = 75%.
    expect(screen.getByTestId('reader-rail-right').textContent).toBe('75%');
  });

  it('rewrites relative stylesheet, img and SVG image URLs to the EPUB resource route', () => {
    const doc = document.implementation.createHTMLDocument('ch');
    doc.head.innerHTML = '<link rel="stylesheet" href="../Styles/book.css" />';
    doc.body.innerHTML =
      '<img src="images/fig%201.png" /><svg><image xlink:href="../cover.jpeg" /></svg>';
    rewriteEpubSubresources(doc, 66, 'OEBPS/Text/ch1.xhtml');
    expect(doc.querySelector('link')!.getAttribute('href')).toBe(
      '/api/reader/epub/66/resource?path=OEBPS%2FStyles%2Fbook.css',
    );
    expect(doc.querySelector('img')!.getAttribute('src')).toBe(
      '/api/reader/epub/66/resource?path=OEBPS%2FText%2Fimages%2Ffig%201.png',
    );
    expect(doc.querySelector('image')!.getAttribute('href')).toBe(
      '/api/reader/epub/66/resource?path=OEBPS%2Fcover.jpeg',
    );
  });
});
