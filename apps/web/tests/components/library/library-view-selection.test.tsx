/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LibraryView } from '@/app/(app)/library/LibraryView';
import { AddDialogProvider } from '@/components/add/AddDialogProvider';
import type { SeriesRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  usePathname: () => '/library',
  useSearchParams: () => new URLSearchParams(),
}));

function renderWithProviders(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <AddDialogProvider>{ui}</AddDialogProvider>
    </QueryClientProvider>,
  );
}

function makeSeries(id: number, title: string, monitoring: SeriesRow['monitoring']): SeriesRow {
  return {
    id,
    contentType: 'ebook',
    titleEnglish: title,
    titleRomaji: null,
    titleNative: null,
    status: 'releasing',
    monitoring,
    totalVolumes: 10,
    addedAt: new Date(2024, 0, id),
    updatedAt: new Date(2024, 0, id),
    rootPath: `/lib/${title}`,
  } as unknown as SeriesRow;
}

const SERIES = [makeSeries(1, 'Alpha', 'all'), makeSeries(2, 'Bravo', 'none')];

function renderLibrary() {
  return renderWithProviders(<LibraryView series={SERIES} canManageCollections memberships={[]} />);
}

describe('LibraryView selection mode', () => {
  it('drops selections hidden by a filter and toggles with Space', () => {
    renderLibrary();
    fireEvent.click(screen.getByTestId('library-select-toggle'));
    const a = screen.getByTestId('select-card-1');
    const b = screen.getByTestId('select-card-2');
    fireEvent.keyDown(a, { key: ' ' });
    fireEvent.click(b);
    expect(screen.getByText('2 selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /filter library/i }));
    const menu = document.querySelector('.filter-menu-combined') as HTMLElement;
    const row = within(menu)
      .getAllByRole('menuitemradio')
      .find((el) => el.textContent?.includes('Unmonitored'));
    fireEvent.click(row!);
    expect(screen.getByText('1 selected')).toBeTruthy();
  });
});
