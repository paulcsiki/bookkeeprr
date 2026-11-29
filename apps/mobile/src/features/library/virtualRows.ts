import { itemKey, type LibraryItem } from './libraryModel';

/** One virtualized row: a line of grid cells, or one list row. */
export type VirtualRow =
  | { kind: 'grid'; key: string; items: LibraryItem[] }
  | { kind: 'list'; key: string; item: LibraryItem; first: boolean };

/** Series into list rows: `cols` per row for the grid, one per row for the list. */
export function rowsOf(items: LibraryItem[], cols: number, grid: boolean): VirtualRow[] {
  if (!grid) {
    return items.map((item, i) => ({ kind: 'list', key: itemKey(item), item, first: i === 0 }));
  }
  const out: VirtualRow[] = [];
  for (let i = 0; i < items.length; i += cols) {
    const chunk = items.slice(i, i + cols);
    out.push({ kind: 'grid', key: chunk.map(itemKey).join('|'), items: chunk });
  }
  return out;
}

/** The scroll position of a series' row: its row index. */
export function rowIndexOf(index: number, cols: number, grid: boolean): number {
  return grid ? Math.floor(index / cols) : index;
}

/** The index of the first series in a row: where a re-chunk (a turn) keeps the place. */
export function firstItemOfRow(row: number, cols: number, grid: boolean): number {
  return grid ? row * cols : row;
}
