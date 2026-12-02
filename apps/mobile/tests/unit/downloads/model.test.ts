import type { DownloadUnit } from '@/features/downloads/model';
import {
  buildDownloadGroups,
  fmtBytes,
  groupPickState,
  groupProgress,
  pickedBytes,
  pickedLabel,
  sortGroups,
  storageSummary,
  unitStateOf,
  volumeReadableKey,
  withoutUnits,
} from '@/features/downloads/model';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';
import type { DownloadEntry } from '@/state/readerDownloadsStore';

const MB = 1024 * 1024;

function disk(over: Partial<OfflineItem> & Pick<OfflineItem, 'seriesName'>): OfflineItem {
  const volumes = over.volumes ?? [];
  return {
    readableKey: volumes[0]?.readableKey ?? 'x',
    readableKeys: volumes.map((v) => v.readableKey),
    volumeCount: volumes.length,
    title: over.seriesName,
    contentType: 'manga',
    coverUrl: null,
    hue: 0,
    seriesId: null,
    bytes: volumes.reduce((s, v) => s + v.bytes, 0),
    lastReadAt: 0,
    downloadedAt: 0,
    resolved: true,
    broken: false,
    volumes,
    ...over,
  };
}
const vol = (n: number, at = n) => ({
  readableKey: `page_file_${n}`,
  title: `Vol. ${n}`,
  bytes: n * MB,
  broken: false,
  downloadedAt: at,
});
const live = (over: Partial<DownloadEntry>): DownloadEntry => ({
  state: 'downloading',
  pct: 50,
  bytes: MB,
  ...over,
});

const vinland = disk({ seriesName: 'Vinland Saga', seriesId: 1, volumes: [vol(9), vol(8)] });
const dune = disk({
  seriesName: 'Dune',
  contentType: 'ebook',
  volumes: [{ ...vol(20, 100), title: 'Dune' }],
});

describe('fmtBytes', () => {
  it('formats KB, MB and GB', () => {
    expect(fmtBytes(0)).toBe('0 MB');
    expect(fmtBytes(500 * 1024)).toBe('500 KB');
    expect(fmtBytes(3.4 * MB)).toBe('3.4 MB');
    expect(fmtBytes(148 * MB)).toBe('148 MB');
    expect(fmtBytes(1.5 * 1024 * MB)).toBe('1.5 GB');
  });
});

describe('unitStateOf', () => {
  it('maps store states, Wi-Fi waits and blocked queues', () => {
    expect(unitStateOf(live({}), false)).toBe('downloading');
    expect(unitStateOf(live({ state: 'paused' }), false)).toBe('paused');
    expect(unitStateOf(live({ state: 'queued' }), false)).toBe('queued');
    expect(unitStateOf(live({ state: 'queued' }), true)).toBe('waiting-wifi');
    expect(unitStateOf(live({ state: 'error', failReason: 'wifi-required' }), false)).toBe(
      'waiting-wifi',
    );
    expect(unitStateOf(live({ state: 'error' }), false)).toBe('failed');
  });
});

describe('buildDownloadGroups', () => {
  it('groups disk copies by series and orders items by number', () => {
    const [g] = buildDownloadGroups([vinland], {}, false);
    expect(g?.title).toBe('Vinland Saga');
    expect(g?.units.map((u) => u.label)).toEqual(['Vol. 8', 'Vol. 9']);
    expect(g?.units[0]).toMatchObject({
      readableKey: 'page:file:8',
      source: 'disk',
      state: 'done',
    });
    expect(g?.bytes).toBe(17 * MB);
  });

  it('labels a one-item book by its content type instead of repeating the title', () => {
    const [g] = buildDownloadGroups([dune], {}, false);
    expect(g?.units[0]?.label).toBe('eBook');
  });

  it('files in-flight work under its series by id, else by name, else its own group', () => {
    const groups = buildDownloadGroups(
      [vinland, dune],
      {
        'page:file:10': live({ seriesId: 1, volumeLabel: 'Vol. 10', seriesName: 'Other name' }),
        'page:file:21': live({ state: 'paused', seriesName: 'Dune', title: 'Dune Messiah' }),
        'audio:vol:5': live({ seriesName: 'Hail Mary', contentType: 'audio', title: 'Hail Mary' }),
        'page:file:99': live({ state: 'done' }),
      },
      false,
    );
    expect(groups).toHaveLength(3);
    const v = groups.find((g) => g.title === 'Vinland Saga')!;
    expect(v.units.map((u) => u.label)).toEqual(['Vol. 8', 'Vol. 9', 'Vol. 10']);
    expect(v.units[2]).toMatchObject({ source: 'store', state: 'downloading', pct: 50 });
    expect(groups.find((g) => g.title === 'Dune')!.units).toHaveLength(2);
    const audio = groups.find((g) => g.title === 'Hail Mary')!;
    expect(audio.type).toBe('audio');
    expect(audio.units[0]?.label).toBe('Audiobook');
  });

  it('shows a re-download in place of its disk row', () => {
    const [g] = buildDownloadGroups([vinland], { 'page:file:9': live({ seriesId: 1 }) }, false);
    expect(g?.units).toHaveLength(2);
    expect(g?.units.find((u) => u.readableKey === 'page:file:9')?.source).toBe('store');
  });
});

describe('sortGroups', () => {
  it('recent puts work in progress first, then newest download', () => {
    const groups = buildDownloadGroups(
      [vinland, dune],
      { 'audio:vol:5': live({ seriesName: 'Hail Mary' }) },
      false,
    );
    expect(sortGroups(groups, 'recent').map((g) => g.title)).toEqual([
      'Hail Mary',
      'Dune',
      'Vinland Saga',
    ]);
    expect(sortGroups(groups, 'largest').map((g) => g.title)).toEqual([
      'Dune',
      'Vinland Saga',
      'Hail Mary',
    ]);
  });
});

describe('storage + selection', () => {
  const groups = buildDownloadGroups(
    [vinland, dune],
    { 'page:file:10': live({ seriesId: 1, volumeLabel: 'Vol. 10' }) },
    false,
  );

  it('sums used bytes per type and counts files and work in progress', () => {
    const s = storageSummary(groups);
    expect(s).toMatchObject({ titles: 2, files: 3, inProgress: 1 });
    expect(s.byType.manga).toBe(18 * MB);
    expect(s.byType.ebook).toBe(20 * MB);
    expect(s.usedBytes).toBe(38 * MB);
  });

  it('labels picks by whole titles or items and sums their size', () => {
    const v = groups.find((g) => g.title === 'Vinland Saga')!;
    const all = new Set(v.units.map((u) => u.key));
    expect(pickedLabel(groups, new Set())).toBe('Select items');
    expect(pickedLabel(groups, all)).toBe('1 title · 3 items');
    expect(pickedLabel(groups, new Set(['page_file_8']))).toBe('1 item');
    expect(groupPickState(v, new Set(['page_file_8']))).toBe('some');
    expect(groupPickState(v, all)).toBe('all');
    expect(pickedBytes(groups, new Set(['page_file_8', 'page_file_9']))).toBe(17 * MB);
  });

  it('withoutUnits hides pending removals and empty groups', () => {
    const left = withoutUnits(groups, new Set(['page_file_20', 'page_file_8']));
    expect(left.map((g) => g.title)).toEqual(['Vinland Saga']);
    expect(left[0]?.units).toHaveLength(2);
  });
});

it('volumeReadableKey matches unit keys per content type', () => {
  expect(volumeReadableKey('manga', { id: 3, libraryFileId: 12 })).toBe('page:file:12');
  expect(volumeReadableKey('manga', { id: 3, libraryFileId: null })).toBeNull();
  expect(volumeReadableKey('audio', { id: 3 })).toBe('audio:vol:3');
});

describe('groupProgress', () => {
  const unit = (state: DownloadUnit['state'], pct?: number, key = 'a') => ({
    key,
    readableKey: key,
    source: 'store' as const,
    label: key,
    bytes: 5 * MB,
    state,
    pct,
    downloadedAt: 0,
  });
  const grp = (units: DownloadUnit[]) => ({
    id: 'g',
    title: 'Bleach',
    type: 'manga' as const,
    coverUrl: null,
    seriesId: 1,
    units,
    bytes: 0,
    latest: 0,
  });

  it('is null when everything is done', () => {
    expect(groupProgress(grp([unit('done', undefined, 'a')]))).toBeNull();
  });
  it('averages pct across all units with a known total', () => {
    const p = groupProgress(grp([unit('downloading', 50, 'a'), unit('done', undefined, 'b')]));
    expect(p).toEqual({ state: 'downloading', pct: 75, active: 1 });
  });
  it('is indeterminate while downloading at 0', () => {
    expect(groupProgress(grp([unit('downloading', 0)]))?.pct).toBeNull();
  });
  it('reports paused and failed with their last pct', () => {
    expect(groupProgress(grp([unit('paused', 40)]))).toMatchObject({ state: 'paused', pct: 40 });
    expect(groupProgress(grp([unit('failed', 10)]))).toMatchObject({ state: 'failed', pct: 10 });
  });
  it('prefers downloading over paused', () => {
    expect(groupProgress(grp([unit('paused', 10, 'a'), unit('downloading', 10, 'b')]))?.state).toBe(
      'downloading',
    );
  });
});
