// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReaderManifest } from '@bookkeeprr/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response('{}', { status: 200 })),
}));

import { ReaderShell, type ChromeApi } from '@/components/reader/ReaderShell';

const manifest = {
  readableKey: 'page:file:1',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'T',
  author: 'A',
  seriesId: 1,
  volumeId: 1,
  pageCount: 2,
  progress: {
    readableKey: 'page:file:1',
    position: 0,
    locator: null,
    finished: false,
    restartedFromFinish: false,
  },
} as unknown as ReaderManifest;

let api: ChromeApi;

function mount(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReaderShell
        manifest={manifest}
        kind="comics"
        position={0.2}
        save="saved"
        sub="Vol 1"
        rail={<div data-testid="rail-content" />}
        bookmark={null}
        onGoBookmark={() => {}}
        display={() => null}
      >
        {(a) => {
          api = a;
          return <div />;
        }}
      </ReaderShell>
    </QueryClientProvider>,
  );
}

function setReduced(on: boolean): void {
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes('reduce'),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

describe('reader chrome show/hide animation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    setReduced(false);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('fades and slides out, stays mounted during the animation, then unmounts', () => {
    mount();
    const top = screen.getByTestId('reader-topbar-wrap');
    expect(top.style.opacity).toBe('1');
    expect(top.style.pointerEvents).toBe('auto');
    expect(top.style.transition).toContain('opacity 280ms');

    act(() => api.toggleChrome());
    const hiding = screen.getByTestId('reader-topbar-wrap');
    expect(hiding.style.opacity).toBe('0');
    expect(hiding.style.transform).toBe('translateY(-12px)');
    expect(hiding.style.pointerEvents).toBe('none');
    expect(hiding.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByTestId('reader-rail-wrap').style.transform).toBe('translateY(120%)');

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId('reader-topbar-wrap')).toBeNull();
    expect(screen.queryByTestId('reader-rail-wrap')).toBeNull();
  });

  it('fades back in on show', () => {
    mount();
    act(() => api.toggleChrome());
    act(() => {
      vi.advanceTimersByTime(300);
    });
    act(() => api.toggleChrome());
    expect(screen.getByTestId('reader-topbar-wrap').style.opacity).toBe('0');
    act(() => {
      vi.advanceTimersByTime(40);
    });
    const top = screen.getByTestId('reader-topbar-wrap');
    expect(top.style.opacity).toBe('1');
    expect(top.style.pointerEvents).toBe('auto');
  });

  it('swaps immediately with prefers-reduced-motion', () => {
    setReduced(true);
    mount();
    act(() => api.toggleChrome());
    expect(screen.queryByTestId('reader-topbar-wrap')).toBeNull();
    act(() => api.toggleChrome());
    expect(screen.getByTestId('reader-topbar-wrap').style.opacity).toBe('1');
  });

  it('collapses the comics bars in flow so the page area resizes smoothly', () => {
    mount();
    const grid = screen.getByTestId('reader-topbar-wrap').parentElement!.parentElement!;
    expect(grid.style.gridTemplateRows).toBe('1fr');
    expect(grid.style.transition).toContain('grid-template-rows 280ms');
    act(() => api.toggleChrome());
    expect(grid.style.gridTemplateRows).toBe('0fr');
    expect((grid.firstElementChild as HTMLElement).style.overflow).toBe('hidden');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId('reader-topbar-wrap')).toBeNull();
  });

  it('transitions the comics stage padding', () => {
    // Class-level contract: the stage animates its padding like the old reader.
    // (Rendered by ComicsReader; asserted via source to avoid a page-load harness.)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const src = require('node:fs').readFileSync(
      'src/components/reader/ComicsReader.tsx',
      'utf8',
    ) as string;
    expect(src).toContain('transition-[padding]');
  });
});
