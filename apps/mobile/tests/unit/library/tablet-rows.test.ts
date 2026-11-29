import { itemKey, type LibraryItem } from '@/features/library/libraryModel';
import {
  buildTabletRows,
  firstBodyRowIndex,
  firstKeyOfTabletRow,
  stripRowIndex,
  tabletRowIndexByKey,
} from '@/features/library/tablet/tabletRows';

const series = (id: number) => ({ kind: 'series', series: { id } }) as unknown as LibraryItem;
const group = (id: number) =>
  ({ kind: 'group', group: { id, name: `G${id}` } }) as unknown as LibraryItem;
const cards = Array.from({ length: 10 }, (_, i) => series(i));
const base = {
  toolbar: true,
  facets: false,
  node: false,
  strip: false,
  view: 'grid' as const,
  cols: 4,
  lanes: false,
  cardItems: cards,
  items: [group(1), ...cards],
};

describe('tablet rows', () => {
  it('toolbar first (sticky), then grid rows chunked by the column count', () => {
    const rows = buildTabletRows(base);
    expect(rows[0]?.kind).toBe('toolbar');
    expect(rows.slice(1).map((r) => (r.kind === 'grid' ? r.items.length : -1))).toEqual([4, 4, 2]);
    expect(firstBodyRowIndex(rows)).toBe(1);
  });

  it('a new column count re-chunks the same cards', () => {
    expect(buildTabletRows({ ...base, cols: 5 }).filter((r) => r.kind === 'grid')).toHaveLength(2);
    expect(buildTabletRows({ ...base, cols: 2 }).filter((r) => r.kind === 'grid')).toHaveLength(5);
  });

  it('facets and the groups strip sit between the toolbar and the cards, the first body row leads', () => {
    const rows = buildTabletRows({ ...base, facets: true, strip: true });
    expect(rows.map((r) => r.kind)).toEqual(['toolbar', 'facets', 'strip', 'grid', 'grid', 'grid']);
    expect(rows.filter((r) => 'lead' in r && r.lead)).toHaveLength(1);
    expect(stripRowIndex(rows)).toBe(2);
  });

  it('list mode has a lane header (wide panes) and one row per item including groups', () => {
    const rows = buildTabletRows({ ...base, view: 'list', lanes: true });
    expect(rows.map((r) => r.kind).slice(0, 3)).toEqual(['toolbar', 'listHeader', 'list']);
    expect(rows.filter((r) => r.kind === 'list')).toHaveLength(11);
    expect(buildTabletRows({ ...base, view: 'list' }).some((r) => r.kind === 'listHeader')).toBe(
      false,
    );
  });

  it('a state (offline, loading, empty) replaces the series rows with one node row', () => {
    const rows = buildTabletRows({ ...base, node: true, strip: true });
    expect(rows.map((r) => r.kind)).toEqual(['toolbar', 'node']);
    expect(buildTabletRows({ ...base, toolbar: false, node: true }).map((r) => r.kind)).toEqual([
      'node',
    ]);
  });

  it('maps every card to its row and names the first series of a row', () => {
    const rows = buildTabletRows(base);
    const byKey = tabletRowIndexByKey(rows);
    expect(byKey.get(itemKey(cards[0]!))).toBe(1);
    expect(byKey.get(itemKey(cards[5]!))).toBe(2);
    expect(byKey.get(itemKey(cards[9]!))).toBe(3);
    expect(firstKeyOfTabletRow(rows[2]!)).toBe(itemKey(cards[4]!));
    // The sticky toolbar says nothing about where the user is; chrome rows mean "at the top".
    expect(firstKeyOfTabletRow(rows[0]!)).toBeUndefined();
    const withChrome = buildTabletRows({ ...base, facets: true, strip: true });
    expect(firstKeyOfTabletRow(withChrome[1]!)).toBeNull();
    expect(firstKeyOfTabletRow(withChrome[2]!)).toBeNull();
  });
});
