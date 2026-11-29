import {
  COVER_MIN,
  coverColumns,
  fluidColumns,
  groupMenuGroups,
  isRecentlyUpdated,
  moreMenuGroups,
  seriesMenuGroups,
  showsLanes,
  showsTabletRail,
  sortMenuGroups,
  updatedLabel,
} from '@/features/library/tablet/model';
import type { SeriesSummary } from '@/api/schemas';

const NOW = Date.parse('2026-11-23T12:00:00Z');
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

const series = (over: Partial<SeriesSummary> = {}): SeriesSummary =>
  ({
    id: 1,
    title: 'Berserk',
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 41,
    downloaded: 30,
    readState: 'unread',
    health: 'missing',
    groupId: null,
    groupPath: '',
    ...over,
  }) as SeriesSummary;

const noop = () => undefined;
const handlers = {
  onRead: noop,
  onOpen: noop,
  onMove: noop,
  onToggleMonitor: noop,
  onDownload: noop,
  onRemoveFromDevice: noop,
};
const labels = (groups: { label: string }[][]) => groups.map((g) => g.map((i) => i.label));

describe('fluid grid columns', () => {
  it('fits as many minimum-width cells as the pane allows (auto-fill, 16 gap)', () => {
    // 1116 = 1180 - 2 * 32 gutter: 176 cells fit 5 (5 * 176 + 4 * 16 = 944; 6 would need 1136).
    expect(fluidColumns(1116, 176)).toBe(5);
    expect(coverColumns(1116, 's')).toBe(8);
    expect(coverColumns(1116, 'l')).toBe(4);
    // Portrait iPad content width.
    expect(coverColumns(756, 'm')).toBe(4);
    expect(coverColumns(700, 'm')).toBe(3);
  });

  it('never drops below one column and ignores an unmeasured pane', () => {
    expect(fluidColumns(100, 176)).toBe(1);
    expect(fluidColumns(0, 176)).toBe(1);
    expect(fluidColumns(NaN, 176)).toBe(1);
  });

  it('cover sizes grow monotonically', () => {
    expect(COVER_MIN.s).toBeLessThan(COVER_MIN.m);
    expect(COVER_MIN.m).toBeLessThan(COVER_MIN.l);
  });
});

describe('list lanes and the A-Z rail', () => {
  it('lanes need a 1000 wide pane', () => {
    expect(showsLanes(999)).toBe(false);
    expect(showsLanes(1000)).toBe(true);
  });

  it('the rail is for title sorts with more than 12 cards', () => {
    expect(showsTabletRail('title:asc', 13)).toBe(true);
    expect(showsTabletRail('title:desc', 13)).toBe(true);
    expect(showsTabletRail('title:asc', 12)).toBe(false);
    expect(showsTabletRail('added_at:desc', 40)).toBe(false);
  });
});

describe('updated label', () => {
  it('reads as relative time', () => {
    expect(updatedLabel(day(0), NOW)).toBe('Today');
    expect(updatedLabel(day(1), NOW)).toBe('Yesterday');
    expect(updatedLabel(day(5), NOW)).toBe('5 d ago');
    expect(updatedLabel(day(21), NOW)).toBe('3 wk ago');
    expect(updatedLabel(day(120), NOW)).toBe('4 mo ago');
    expect(updatedLabel(day(900), NOW)).toBe('2 y ago');
  });

  it('shows a dash for a missing or bad timestamp', () => {
    expect(updatedLabel(null, NOW)).toBe('-');
    expect(updatedLabel('nope', NOW)).toBe('-');
  });

  it('flags the last week as recent', () => {
    expect(isRecentlyUpdated(day(6), NOW)).toBe(true);
    expect(isRecentlyUpdated(day(7), NOW)).toBe(false);
    expect(isRecentlyUpdated(null, NOW)).toBe(false);
  });
});

describe('menus', () => {
  it('sort menu checks the active sort', () => {
    const picked: string[] = [];
    const [g] = sortMenuGroups('title:asc', (s) => picked.push(s));
    expect(g!.map((i) => i.id)).toContain('sort-title:asc');
    expect(g![0]!.label).toBe('Recently added');
    g!.find((i) => i.id === 'sort-type')!.onPress();
    expect(picked).toEqual(['type']);
  });

  it('admin series menu: read, open, move, monitor, download', () => {
    const g = seriesMenuGroups(
      series({ monitored: false }),
      { admin: true, onDevice: false, device: 'this iPad' },
      handlers,
    );
    expect(labels(g)).toEqual([
      ['Read', 'Open series'],
      ['Move to group', 'Monitor new releases', 'Download to this iPad'],
    ]);
  });

  it('admin series menu adds Convert to collection when offered', () => {
    const g = seriesMenuGroups(
      series({ contentType: 'ebook', monitored: false }),
      { admin: true, onDevice: false, device: 'this iPad' },
      { ...handlers, onConvert: () => undefined },
    );
    expect(labels(g)[1]).toContain('Convert to collection');
    const member = seriesMenuGroups(
      series({ contentType: 'ebook' }),
      { admin: false, onDevice: false, device: 'this iPad' },
      { ...handlers, onConvert: () => undefined },
    );
    expect(labels(member)[1]).not.toContain('Convert to collection');
  });

  it('member series menu has no move or monitor', () => {
    const g = seriesMenuGroups(
      series(),
      { admin: false, onDevice: false, device: 'this tablet' },
      handlers,
    );
    expect(labels(g)).toEqual([['Read', 'Open series'], ['Download to this tablet']]);
  });

  it('content type and state aware: Listen, Resume, Stop monitoring, Remove', () => {
    const audio = series({ contentType: 'audio', readState: 'reading', monitored: true });
    const g = seriesMenuGroups(
      audio,
      { admin: true, onDevice: true, device: 'this tablet' },
      handlers,
    );
    expect(labels(g)).toEqual([
      ['Resume listening', 'Open series'],
      ['Move to group', 'Stop monitoring', 'Remove from this tablet'],
    ]);
  });

  it('nothing on disk hides the read item', () => {
    const g = seriesMenuGroups(
      series({ downloaded: 0 }),
      { admin: false, onDevice: false, device: 'this iPad' },
      handlers,
    );
    expect(labels(g)[0]).toEqual(['Open series']);
  });

  it('group and More menus', () => {
    const calls: string[] = [];
    const g = groupMenuGroups({
      onRename: () => calls.push('rename'),
      onNewSubgroup: () => calls.push('sub'),
      onDelete: () => calls.push('delete'),
    });
    expect(labels(g)).toEqual([['Rename', 'New subgroup'], ['Delete group']]);
    expect(g[1]![0]!.danger).toBe(true);
    g.flat().forEach((i) => i.onPress());
    expect(calls).toEqual(['rename', 'sub', 'delete']);
    expect(labels(moreMenuGroups({ onNewGroup: noop, onImport: noop }))).toEqual([
      ['New group'],
      ['Import a folder'],
    ]);
  });
});
