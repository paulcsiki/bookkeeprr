// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type PropsWithChildren } from 'react';
import type { ReaderManifest } from '@bookkeeprr/types';
import type { UseQueryResult } from '@tanstack/react-query';

// Mock the manifest hook so we can drive the shell through each state.
const useManifestMock = vi.fn();
vi.mock('@/components/reader/hooks/useManifest', () => ({
  useManifest: (...args: unknown[]) => useManifestMock(...args),
}));

// The shell calls useRouter() to wire the in-reader back button; stub it so
// there's no AppRouter context requirement in jsdom.
const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response('{}', { status: 200 })),
}));

import { Reader } from '@/components/reader/Reader';

function comicsManifest(): ReaderManifest {
  return {
    readableKey: 'page:file:42',
    contentType: 'comic',
    reader: 'comics',
    format: 'cbz',
    title: 'Test Comic',
    author: 'A. Penciller',
    seriesId: 1,
    volumeId: 7,
    pageCount: 24,
    progress: {
      readableKey: 'page:file:42',
      position: 0,
      locator: null,
      finished: false,
      restartedFromFinish: false,
    },
  };
}

/** Build a minimal UseQueryResult-shaped object for the mock. */
function queryState(
  over: Partial<UseQueryResult<ReaderManifest, Error>>,
): UseQueryResult<ReaderManifest, Error> {
  return {
    data: undefined,
    error: null,
    isLoading: false,
    isError: false,
    isSuccess: false,
    isPending: false,
    status: 'pending',
    ...over,
  } as UseQueryResult<ReaderManifest, Error>;
}

function Wrapper({ children }: PropsWithChildren): React.JSX.Element {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('Reader shell', () => {
  beforeEach(() => {
    cleanup();
    useManifestMock.mockReset();
  });

  it('shows a loading indicator while the manifest loads', () => {
    useManifestMock.mockReturnValue(
      queryState({ isLoading: true, isPending: true, status: 'pending' }),
    );
    render(
      <Wrapper>
        <Reader fileId={42} />
      </Wrapper>,
    );
    expect(screen.getByTestId('reader-loading')).toBeTruthy();
  });

  it('shows a friendly error with Back to series and Try again', () => {
    const refetch = vi.fn();
    useManifestMock.mockReturnValue(
      queryState({ isError: true, error: new Error('not_found'), status: 'error', refetch }),
    );
    render(
      <Wrapper>
        <Reader fileId={42} />
      </Wrapper>,
    );
    expect(screen.getByText(/couldn.t open this title/i)).toBeTruthy();
    expect(screen.getByText('not_found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /back to series/i }));
    expect(pushMock).toHaveBeenCalledWith('/library');
  });

  // Regression (bug: FinishedView never showed). The server never returns a
  // manifest that is `finished && !restartedFromFinish`, so the only way to
  // reach the Finished screen is moving past the end while reading.
  it('shows the Finished screen when the reader turns past the last page', () => {
    const m = comicsManifest();
    m.pageCount = 3;
    m.progress.position = 1;
    m.progress.locator = { page: 2 };
    m.upNext = { volumeId: 8, title: 'Vol. 2', reader: 'comics', fileId: 43 };
    useManifestMock.mockReturnValue(queryState({ data: m, isSuccess: true, status: 'success' }));
    render(
      <Wrapper>
        <Reader fileId={42} />
      </Wrapper>,
    );
    expect(screen.queryByTestId('reader-finished')).toBeNull();
    fireEvent.keyDown(window, { key: 'ArrowRight' }); // comic → LTR: forward
    expect(screen.getByTestId('reader-finished')).toBeTruthy();
    expect(screen.getByText('Test Comic, Vol. 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Up next/i }));
    expect(pushMock).toHaveBeenCalledWith('/read/f/43');
  });

  it('Start over leaves the Finished screen and reopens at the first page', () => {
    const m = comicsManifest();
    m.pageCount = 3;
    m.progress.position = 1;
    m.progress.locator = { page: 2 };
    useManifestMock.mockReturnValue(queryState({ data: m, isSuccess: true, status: 'success' }));
    const { container } = render(
      <Wrapper>
        <Reader fileId={42} />
      </Wrapper>,
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: /start over/i }));
    expect(screen.queryByTestId('reader-finished')).toBeNull();
    const imgs = Array.from(container.querySelectorAll('img[alt="Page 1"]'));
    expect(imgs.length).toBeGreaterThan(0);
  });

  it('dispatches to the comics reader on a comics manifest', () => {
    useManifestMock.mockReturnValue(
      queryState({
        data: comicsManifest(),
        isSuccess: true,
        status: 'success',
      }),
    );
    render(
      <Wrapper>
        <Reader fileId={42} />
      </Wrapper>,
    );
    expect(screen.getByTestId('reader-comics')).toBeTruthy();
  });
});
