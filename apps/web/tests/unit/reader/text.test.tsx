// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type PropsWithChildren } from 'react';
import type { ReaderManifest } from '@bookkeeprr/types';
import { TextReader } from '@/components/reader/TextReader';

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response('{}', { status: 200 })),
}));

// pdf.js cannot run its worker / canvas under jsdom — mock the module so
// PdfSurface mounts and exercises its lifecycle without a real document.
const fakeRender = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
const fakeGetPage = vi.fn(async () => ({
  getViewport: () => ({ width: 600, height: 800 }),
  render: fakeRender,
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(() => ({
    promise: Promise.resolve({ numPages: 2, getPage: fakeGetPage }),
  })),
}));

function epubManifest(): ReaderManifest {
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
      position: 0,
      locator: null,
      finished: false,
      restartedFromFinish: false,
    },
  };
}

function pdfManifest(): ReaderManifest {
  return {
    readableKey: 'page:file:9',
    contentType: 'ebook',
    reader: 'text',
    format: 'pdf',
    title: 'A PDF',
    author: null,
    seriesId: 2,
    volumeId: null,
    pageCount: 2,
    progress: {
      readableKey: 'page:file:9',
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

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TextReader (epub)', () => {
  it('renders an iframe pointing at the epub resource route for the current spine item', () => {
    const { container } = render(
      <Wrapper>
        <TextReader manifest={epubManifest()} />
      </Wrapper>,
    );
    const iframe = container.querySelector('iframe');
    expect(iframe).toBeTruthy();
    const src = iframe?.getAttribute('src') ?? '';
    expect(src).toContain('/api/reader/epub/7/resource?path=');
    expect(decodeURIComponent(src)).toContain('OEBPS/ch1.xhtml');
  });

  it('sandboxes the iframe without allow-scripts', () => {
    const { container } = render(
      <Wrapper>
        <TextReader manifest={epubManifest()} />
      </Wrapper>,
    );
    const sandbox = container.querySelector('iframe')?.getAttribute('sandbox') ?? '';
    expect(sandbox).toContain('allow-same-origin');
    expect(sandbox).not.toContain('allow-scripts');
  });
});

describe('TextReader (pdf)', () => {
  it('mounts a canvas surface for a pdf manifest', async () => {
    const { container } = render(
      <Wrapper>
        <TextReader manifest={pdfManifest()} />
      </Wrapper>,
    );
    await waitFor(() => {
      expect(container.querySelector('canvas')).toBeTruthy();
    });
  });

  it('fits the whole page by default and fills the width when the stored fit says so', async () => {
    const { container, unmount } = render(
      <Wrapper>
        <TextReader manifest={pdfManifest()} />
      </Wrapper>,
    );
    await waitFor(() =>
      expect(container.querySelector('[data-testid="pdf-surface"]')).toBeTruthy(),
    );
    expect(container.querySelector('[data-testid="pdf-surface"]')?.getAttribute('data-fit')).toBe(
      'height',
    );
    unmount();
    window.localStorage.setItem(
      'bookkeeprr-reader-settings:text',
      JSON.stringify({ fit: 'width' }),
    );
    const second = render(
      <Wrapper>
        <TextReader manifest={pdfManifest()} />
      </Wrapper>,
    );
    await waitFor(() =>
      expect(
        second.container.querySelector('[data-testid="pdf-surface"]')?.getAttribute('data-fit'),
      ).toBe('width'),
    );
    window.localStorage.removeItem('bookkeeprr-reader-settings:text');
  });
});

// Regression (bug: EPUB / PDF table of contents unused). The server extracts
// the book's TOC into `manifest.toc`; the Contents tab must list it and jump.
describe('TextReader contents (book TOC)', () => {
  it('EPUB: lists the nav TOC with nesting and jumps to the entry spine item', () => {
    const m = epubManifest();
    m.spine = [
      { idx: 0, href: 'ch1.xhtml' },
      { idx: 1, href: 'ch2.xhtml' },
      { idx: 2, href: 'ch3.xhtml' },
    ];
    m.toc = [
      { label: 'Part One', href: 'ch1.xhtml', spineIdx: 0, depth: 0 },
      { label: 'A Section', href: 'ch2.xhtml', spineIdx: 1, depth: 1 },
      { label: 'Part Two', href: 'ch3.xhtml', spineIdx: 2, depth: 0 },
    ];
    const { container } = render(
      <Wrapper>
        <TextReader manifest={m} />
      </Wrapper>,
    );
    // The top bar names the current section from the TOC.
    expect(screen.getAllByText('Part One').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Contents and bookmarks'));
    const list = screen.getByTestId('toc-list');
    expect(within(list).getByRole('button', { name: /A Section/ }).style.paddingLeft).toBe('28px');
    fireEvent.click(within(list).getByRole('button', { name: /Part Two/ }));
    const src = decodeURIComponent(container.querySelector('iframe')?.getAttribute('src') ?? '');
    expect(src).toContain('OEBPS/ch3.xhtml');
  });

  it('PDF: lists the outline and jumps to the entry page', async () => {
    const m = pdfManifest();
    m.pageCount = 20;
    m.toc = [
      { label: 'Intro', href: '', page: 1, depth: 0 },
      { label: 'Methods', href: '', page: 12, depth: 0 },
    ];
    render(
      <Wrapper>
        <TextReader manifest={m} />
      </Wrapper>,
    );
    fireEvent.click(screen.getByLabelText('Contents and bookmarks'));
    const list = screen.getByTestId('toc-list');
    expect(within(list).getByText('p. 12')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: /Methods/ }));
    expect(screen.getByTestId('reader-rail-left').textContent).toBe('Page 12 of 20');
  });

  it('shows an empty Contents state for a book without a TOC', () => {
    render(
      <Wrapper>
        <TextReader manifest={epubManifest()} />
      </Wrapper>,
    );
    fireEvent.click(screen.getByLabelText('Contents and bookmarks'));
    expect(screen.getByTestId('toc-empty')).toBeTruthy();
  });
});

describe('TextReader end of book', () => {
  it('EPUB: Next on the last page of the last spine item reports finished', () => {
    const m = epubManifest();
    m.progress.locator = { spineIdx: 1, pageInItem: 0 };
    m.progress.position = 0.5;
    const onFinished = vi.fn();
    render(
      <Wrapper>
        <TextReader manifest={m} onFinished={onFinished} />
      </Wrapper>,
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it('PDF: Next on the last page reports finished', () => {
    const m = pdfManifest();
    m.progress.position = 1;
    m.progress.locator = { page: 1 };
    const onFinished = vi.fn();
    render(
      <Wrapper>
        <TextReader manifest={m} onFinished={onFinished} />
      </Wrapper>,
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});
