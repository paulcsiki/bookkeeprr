import { rowIndexOf, firstItemOfRow, rowsOf } from '@/features/library/virtualRows';
import type { LibraryItem } from '@/features/library/libraryModel';

const item = (id: number) => ({ kind: 'series', series: { id } }) as unknown as LibraryItem;

describe('virtual rows', () => {
  it('chunks the grid by column count, the last row partial', () => {
    const rows = rowsOf([1, 2, 3, 4, 5, 6, 7].map(item), 3, true);
    expect(rows.map((r) => (r.kind === 'grid' ? r.items.length : 0))).toEqual([3, 3, 1]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(3);
  });

  it('lists one row per item, only the first with the top rule', () => {
    const rows = rowsOf([1, 2, 3].map(item), 3, false);
    expect(rows.map((r) => r.kind === 'list' && r.first)).toEqual([true, false, false]);
  });

  it('maps an item index to its row (grid) or itself (list)', () => {
    expect(rowIndexOf(0, 4, true)).toBe(0);
    expect(rowIndexOf(7, 4, true)).toBe(1);
    expect(rowIndexOf(8, 4, true)).toBe(2);
    expect(rowIndexOf(8, 4, false)).toBe(8);
  });

  it('a landscape column change re-chunks the same items', () => {
    const items = Array.from({ length: 12 }, (_, i) => item(i));
    expect(rowsOf(items, 4, true)).toHaveLength(3);
    expect(rowsOf(items, 6, true)).toHaveLength(2);
  });

  it('a turn keeps the first visible series: portrait row to landscape row', () => {
    // Row 400 of a 3-column grid starts at series 1200; with 5 columns that is row 240.
    const first = firstItemOfRow(400, 3, true);
    expect(first).toBe(1200);
    expect(rowIndexOf(first, 5, true)).toBe(240);
    expect(firstItemOfRow(7, 1, false)).toBe(7);
  });
});
