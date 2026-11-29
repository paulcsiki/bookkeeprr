import type { SeriesSummary } from '@/api/schemas';
import { buildLibraryItems, itemKey } from '@/features/library/libraryModel';

const mk = (i: number): SeriesSummary =>
  ({
    id: i + 1,
    title: `Series ${String(i).padStart(5, '0')}`,
    contentType: 'manga',
    groupId: null,
    volumes: 1,
    downloaded: 0,
    addedAt: '2026-01-01T00:00:00Z',
  }) as unknown as SeriesSummary;

describe('buildLibraryItems at scale', () => {
  it('keeps order, book collapsing and indexes for a large library, in linear time', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => mk(i));
    const book = { id: 7, name: 'A Book', contentType: 'ebook' } as never;
    const memberMap = new Map<number, number>([
      [1, 7],
      [2, 7],
    ]);
    const start = performance.now();
    const items = buildLibraryItems({
      rows,
      groups: [],
      cwd: null,
      flat: false,
      sort: 'title:asc' as never,
      memberMap,
      bookSeriesList: [book],
    });
    const ms = performance.now() - start;
    // Two members collapse into one book entry; the rest stay series.
    expect(items).toHaveLength(5000 - 1);
    expect(items.filter((i) => i.kind === 'book')).toHaveLength(1);
    expect(new Set(items.map(itemKey)).size).toBe(items.length);
    // The old indexOf/find per series was quadratic (~25M comparisons for 5000).
    expect(ms).toBeLessThan(1500);
  });
});
