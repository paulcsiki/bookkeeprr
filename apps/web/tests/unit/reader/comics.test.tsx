// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type PropsWithChildren } from 'react';
import type { ReaderManifest } from '@bookkeeprr/types';
import { ComicsReader } from '@/components/reader/ComicsReader';

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response('{}', { status: 200 })),
}));

function comicsManifest(): ReaderManifest {
  return {
    readableKey: 'page:file:42',
    contentType: 'comic',
    reader: 'comics',
    format: 'cbz',
    title: 'Test Comic',
    author: 'A. Penciller',
    seriesId: 7,
    volumeId: 3,
    pageCount: 14,
    progress: {
      readableKey: 'page:file:42',
      position: 0,
      locator: null,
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

function srcs(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('img')).map((i) => i.getAttribute('src') ?? '');
}

describe('ComicsReader', () => {
  it('renders the current page image from the page API', () => {
    const { container } = render(
      <Wrapper>
        <ComicsReader manifest={comicsManifest()} />
      </Wrapper>,
    );
    expect(srcs(container).some((s) => s.includes('/api/reader/comics/42/page/0'))).toBe(true);
  });

  it('ArrowRight advances to the next page (LTR)', () => {
    const { container } = render(
      <Wrapper>
        <ComicsReader manifest={comicsManifest()} initialDir="ltr" initialSpread="single" />
      </Wrapper>,
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(srcs(container).some((s) => s.includes('/api/reader/comics/42/page/1'))).toBe(true);
  });

  it('shows a page label in the rail', () => {
    render(
      <Wrapper>
        <ComicsReader manifest={comicsManifest()} />
      </Wrapper>,
    );
    expect(screen.getByText('Page 1 of 14')).toBeTruthy();
  });

  it('draws chapter ticks on the progress rail', () => {
    const m = comicsManifest();
    m.pageCount = 10;
    m.chapters = [
      { title: 'Chapter 1', startPage: 1 },
      { title: 'Chapter 2', startPage: 6 },
    ];
    render(
      <Wrapper>
        <ComicsReader manifest={m} />
      </Wrapper>,
    );
    const ticks = screen.getAllByTestId('reader-rail-tick');
    expect(ticks.map((t) => t.style.left)).toEqual(['50%']);
  });

  it('webtoon: finishes only after a real scroll to the bottom once the pages have loaded', () => {
    // An observer that reports the end marker visible at once (as it is while
    // lazy pages have no height yet).
    class EagerIO {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(el: Element) {
        this.cb(
          [{ isIntersecting: true, target: el } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', EagerIO);
    const m = comicsManifest();
    m.pageCount = 3;
    m.progress.position = 0.1;
    const onFinished = vi.fn();
    const { container } = render(
      <Wrapper>
        <ComicsReader manifest={m} initialSpread="webtoon" onFinished={onFinished} />
      </Wrapper>,
    );
    const scroller = screen.getByTestId('comics-webtoon');
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 800 });
    let height = 900;
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => height });
    // Pages not loaded yet: the short list is "at the bottom" but not the end.
    scroller.scrollTop = 100;
    fireEvent.scroll(scroller);
    expect(onFinished).not.toHaveBeenCalled();
    // Pages load and the list grows; scrolling to its real bottom finishes.
    for (const img of Array.from(container.querySelectorAll('img'))) fireEvent.load(img);
    height = 6000;
    scroller.scrollTop = 2000;
    fireEvent.scroll(scroller);
    expect(onFinished).not.toHaveBeenCalled();
    scroller.scrollTop = 5200;
    fireEvent.scroll(scroller);
    expect(onFinished).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
