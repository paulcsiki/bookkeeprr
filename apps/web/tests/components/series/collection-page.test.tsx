/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const openAdd = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/shell/BreadcrumbLabels', () => ({ useBreadcrumbLabel: () => undefined }));
vi.mock('@/components/add/AddDialogProvider', () => ({ useAddDialog: () => ({ open: openAdd }) }));

import {
  BookSeriesDetailView,
  collectionCta,
  type CollectionBook,
} from '@/app/(app)/library/series/[id]/BookSeriesDetail';

const book = (over: Partial<CollectionBook>): CollectionBook => ({
  position: 1,
  title: 'Dune',
  externalRef: null,
  coverUrl: null,
  owned: false,
  seriesId: null,
  read: 'unread',
  pct: null,
  resumeHref: null,
  ...over,
});

const books: CollectionBook[] = [
  book({
    position: 1,
    title: 'Dune',
    owned: true,
    seriesId: 24,
    read: 'reading',
    pct: 38,
    resumeHref: '/read/f/9',
  }),
  book({ position: 2, title: 'Dune Messiah', owned: false, seriesId: 25 }),
  book({ position: 3, title: 'Children of Dune' }),
];

afterEach(cleanup);

function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BookSeriesDetailView
        id={1}
        name="Dune Chronicles"
        contentType="ebook"
        coverUrl={null}
        author="Frank Herbert"
        totalBooks={3}
        memberCount={2}
        description="Arrakis."
        books={books}
      />
    </QueryClientProvider>,
  );
}

describe('collection page', () => {
  it('continues the book in progress', () => {
    expect(collectionCta(books)).toEqual({
      href: '/read/f/9',
      label: 'Continue book 1',
      detail: '38% · Dune',
    });
  });

  it('starts the next owned book when nothing is in progress', () => {
    expect(
      collectionCta([
        book({ owned: true, seriesId: 5, read: 'finished' }),
        book({ position: 2, title: 'B', owned: true, seriesId: 6 }),
      ]),
    ).toEqual({ href: '/library/6', label: 'Start book 2', detail: 'B' });
  });

  it('three book states: on disk, in your library, not in your library', () => {
    mount();
    expect(screen.getByTestId('owned-book-24').getAttribute('href')).toBe('/library/24');
    expect(screen.getByText('38%')).toBeTruthy();
    // In the library but not on disk: links to it, never offers Add.
    expect(screen.getByTestId('in-library-book').getAttribute('href')).toBe('/library/25');
    const adds = screen.getAllByTestId('missing-book-add');
    expect(adds).toHaveLength(1);
    expect(adds[0]!.getAttribute('data-book-title')).toBe('Children of Dune');
    fireEvent.click(adds[0]!);
    expect(openAdd).toHaveBeenCalledWith({ query: 'Children of Dune', contentType: 'ebook' });
    expect(screen.getByText('1 of 3 on disk')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Continue book 1/ }).getAttribute('href')).toBe(
      '/read/f/9',
    );
  });
});
