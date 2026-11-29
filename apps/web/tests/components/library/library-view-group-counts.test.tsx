/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LibraryView } from '@/app/(app)/library/LibraryView';
import { AddDialogProvider } from '@/components/add/AddDialogProvider';
import type { GroupNode } from '@/components/library/groups/lib';
import type { BookSeriesRow, SeriesRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/library',
  useSearchParams: () => new URLSearchParams(),
}));

function makeSeries(id: number, title: string, groupId: number | null): SeriesRow {
  return {
    id,
    contentType: 'ebook',
    titleEnglish: title,
    titleRomaji: null,
    titleNative: null,
    status: 'finished',
    monitoring: 'all',
    totalVolumes: 1,
    groupId,
    addedAt: new Date(2024, 0, id),
    updatedAt: new Date(2024, 0, id),
    rootPath: `/lib/${title}`,
  } as unknown as SeriesRow;
}

const GROUPS = [
  { id: 1, name: 'Sci-fi', parentId: null, path: 'Sci-fi', seriesCount: 1, subgroupCount: 0 },
  { id: 2, name: 'Mixed', parentId: null, path: 'Mixed', seriesCount: 3, subgroupCount: 0 },
] as unknown as GroupNode[];

const BOOK_SERIES = [
  { id: 9, name: 'The Expanse', contentType: 'ebook', memberCount: 2 },
] as unknown as (BookSeriesRow & { memberCount: number })[];

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <AddDialogProvider>
        <LibraryView
          series={[
            makeSeries(1, 'Leviathan Wakes', 1),
            makeSeries(2, 'Calibans War', 2),
            makeSeries(3, 'Dune', 2),
            makeSeries(4, 'Hyperion', 2),
          ]}
          groups={GROUPS}
          bookSeriesList={BOOK_SERIES}
          memberships={[
            { bookSeriesId: 9, seriesId: 1 },
            { bookSeriesId: 9, seriesId: 2 },
          ]}
        />
      </AddDialogProvider>
    </QueryClientProvider>,
  );
}

describe('library group counts', () => {
  it('counts book-series members as their book series, matching the grid', () => {
    renderView();
    expect(screen.getByTestId('folder-card-1').textContent).toContain('1 BOOK SERIES');
    expect(screen.getByTestId('folder-card-1').textContent).not.toContain('1 SERIES');
    expect(screen.getByTestId('folder-card-2').textContent).toContain('1 BOOK SERIES · 2 SERIES');
  });

  it('pluralizes the root subtitle counts', () => {
    renderView();
    expect(screen.getByText(/4 series - 4 monitored · 2 groups/)).toBeTruthy();
  });
});
