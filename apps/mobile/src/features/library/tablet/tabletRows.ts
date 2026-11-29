import { itemKey, type LibraryItem } from '../libraryModel';

/**
 * The rows of the virtualized tablet Library, in display order. The sticky
 * toolbar is row 0 when shown (FlashList sticks data rows, not header
 * children); everything else in the page body follows it.
 */
export type TabletRow =
  | { kind: 'toolbar'; key: string }
  | { kind: 'facets'; key: string; lead: boolean }
  | { kind: 'strip'; key: string; lead: boolean }
  | { kind: 'node'; key: string; lead: boolean }
  | { kind: 'listHeader'; key: string; lead: boolean }
  | { kind: 'grid'; key: string; lead: boolean; items: LibraryItem[] }
  | { kind: 'list'; key: string; lead: boolean; item: LibraryItem };

export function buildTabletRows(a: {
  toolbar: boolean;
  facets: boolean;
  /** A non-list state replaces the series rows: offline, loading, empty, no matches. */
  node: boolean;
  strip: boolean;
  view: 'grid' | 'list';
  cols: number;
  lanes: boolean;
  /** Cards (series and book series) in grid mode. */
  cardItems: LibraryItem[];
  /** Every item (groups, books, series) in list mode. */
  items: LibraryItem[];
}): TabletRow[] {
  const out: TabletRow[] = [];
  if (a.toolbar) out.push({ kind: 'toolbar', key: 'toolbar' });
  let lead = true;
  const next = () => {
    const l = lead;
    lead = false;
    return l;
  };
  if (a.facets) out.push({ kind: 'facets', key: 'facets', lead: next() });
  if (a.node) {
    out.push({ kind: 'node', key: 'node', lead: next() });
    return out;
  }
  if (a.view === 'grid') {
    if (a.strip) out.push({ kind: 'strip', key: 'strip', lead: next() });
    for (let i = 0; i < a.cardItems.length; i += a.cols) {
      const chunk = a.cardItems.slice(i, i + a.cols);
      out.push({
        kind: 'grid',
        key: `g:${chunk.map(itemKey).join('|')}`,
        lead: next(),
        items: chunk,
      });
    }
  } else {
    if (a.lanes) out.push({ kind: 'listHeader', key: 'listHeader', lead: next() });
    for (const item of a.items) {
      out.push({ kind: 'list', key: `l:${itemKey(item)}`, lead: next(), item });
    }
  }
  return out;
}

/**
 * What a row says about where the user is. A series or group key; `null` for
 * chrome at the top of the page (facets, groups strip, list header, a state);
 * `undefined` for the sticky toolbar, which is always on screen.
 */
export function firstKeyOfTabletRow(row: TabletRow): string | null | undefined {
  if (row.kind === 'toolbar') return undefined;
  if (row.kind === 'grid') {
    const it = row.items[0];
    return it ? itemKey(it) : null;
  }
  return row.kind === 'list' ? itemKey(row.item) : null;
}

/** List index of the row showing each item key (grid rows map every cell). */
export function tabletRowIndexByKey(rows: readonly TabletRow[]): Map<string, number> {
  const m = new Map<string, number>();
  rows.forEach((r, i) => {
    if (r.kind === 'grid') for (const it of r.items) m.set(itemKey(it), i);
    else if (r.kind === 'list') m.set(itemKey(r.item), i);
  });
  return m;
}

/** Index of the first row that is part of the page body (after the sticky toolbar). */
export function firstBodyRowIndex(rows: readonly TabletRow[]): number {
  return rows.findIndex((r) => r.kind !== 'toolbar');
}

/** Index of the groups strip row, or -1. */
export function stripRowIndex(rows: readonly TabletRow[]): number {
  return rows.findIndex((r) => r.kind === 'strip');
}
