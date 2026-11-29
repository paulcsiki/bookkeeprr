import type { ImportMatchedItem } from '@/api/schemas';
import {
  blockedReason,
  buildAdoptRows,
  importedLine,
  importTypeToApp,
  isImportable,
  itemFacts,
  mergeCandidates,
  seedRow,
  skippedLines,
} from '@/features/library/import/model';

const cand = (id: string, source = 'anilist') => ({
  sourceId: id,
  title: `T${id}`,
  author: null,
  year: null,
  isbn: null,
  coverUrl: null,
  source,
});
const item = (over: Partial<ImportMatchedItem> = {}): ImportMatchedItem => ({
  path: '/lib/a',
  detectedTitle: 'A',
  contentType: 'manga',
  files: ['/lib/a/1.cbz'],
  sizeBytes: 3 * 1024 * 1024,
  best: null,
  alternatives: [],
  existingSeries: null,
  ...over,
});

describe('import model', () => {
  it('maps API types to the app short names', () => {
    expect(importTypeToApp('light_novel')).toBe('novel');
    expect(importTypeToApp('audiobook')).toBe('audio');
    expect(importTypeToApp('comic')).toBe('comic');
  });

  it('seeds monitor on, the default profile and the best match', () => {
    const s = seedRow(item({ best: cand('1') }), 7);
    expect(s).toEqual({
      monitor: true,
      contentType: 'manga',
      qualityProfileId: 7,
      chosenMatch: cand('1'),
    });
  });

  it('a row needs a match or an existing series', () => {
    expect(isImportable(item(), seedRow(item(), 1))).toBe(false);
    expect(isImportable(item({ best: cand('1') }), seedRow(item({ best: cand('1') }), 1))).toBe(
      true,
    );
    const ex = item({
      existingSeries: { seriesId: 2, title: 'S', contentType: 'manga', volume: 1 },
    });
    expect(isImportable(ex, seedRow(ex, 1))).toBe(true);
  });

  it('says which match a blocked row needs, per content type', () => {
    expect(blockedReason(item(), seedRow(item(), 1))).toBe('Pick an AniList match');
    const c = item({ contentType: 'comic' });
    expect(blockedReason(c, seedRow(c, 1))).toBe('Pick a ComicVine or AniList match');
    const e = item({ contentType: 'ebook' });
    expect(blockedReason(e, seedRow(e, 1))).toBe('Pick a match');
  });

  it('builds rows: flat by default, mirror + scanRoot only when asked', () => {
    const i = item({ best: cand('1') });
    const rows = buildAdoptRows([{ item: i, state: seedRow(i, 3) }], {
      groupId: 4,
      mirror: false,
      scanRoot: null,
      defaultProfileId: 1,
    });
    expect(rows[0]).toEqual({
      item: {
        path: '/lib/a',
        detectedTitle: 'A',
        contentType: 'manga',
        files: ['/lib/a/1.cbz'],
        sizeBytes: 3145728,
      },
      match: cand('1'),
      existingSeries: null,
      monitor: true,
      qualityProfileId: 3,
      groupId: 4,
      structure: 'flat',
    });
    const m = buildAdoptRows([{ item: i, state: { ...seedRow(i, null), contentType: 'comic' } }], {
      groupId: null,
      mirror: true,
      scanRoot: '/lib',
      defaultProfileId: 9,
    });
    expect(m[0]).toMatchObject({
      item: { contentType: 'comic' },
      qualityProfileId: 9,
      groupId: null,
      structure: 'mirror',
      scanRoot: '/lib',
    });
  });

  it('existing-series rows send no match', () => {
    const ex = item({
      best: cand('1'),
      existingSeries: { seriesId: 2, title: 'S', contentType: 'manga', volume: 4 },
    });
    const [r] = buildAdoptRows([{ item: ex, state: seedRow(ex, 1) }], {
      groupId: null,
      mirror: false,
      scanRoot: null,
      defaultProfileId: 1,
    });
    expect(r?.match).toBeNull();
    expect(r?.existingSeries).toMatchObject({ seriesId: 2, volume: 4 });
  });

  it('formats result and skip copy', () => {
    expect(importedLine(1, 1)).toBe('Imported 1 file across 1 series');
    expect(importedLine(5, 2)).toBe('Imported 5 files across 2 series');
    expect(skippedLines([{ path: '/a/b/Foo', reason: 'no match' }])).toBe('Foo: no match');
    expect(
      skippedLines(
        Array.from({ length: 9 }, (_, i) => ({ path: `/x/${i}`, reason: 'r' })),
        2,
      ),
    ).toBe('0: r\n1: r');
    expect(itemFacts({ files: ['a'], sizeBytes: 2 * 1024 * 1024 })).toBe('1 file · 2 MB');
    expect(itemFacts({ files: ['a', 'b'], sizeBytes: 3 * 1024 ** 3 })).toBe('2 files · 3.0 GB');
  });

  it('merges candidates once each, best first', () => {
    const i = item({ best: cand('1'), alternatives: [cand('2'), cand('1')] });
    expect(mergeCandidates(i, [cand('3'), cand('2')]).map((c) => c.sourceId)).toEqual([
      '1',
      '2',
      '3',
    ]);
    expect(mergeCandidates(item(), undefined)).toEqual([]);
  });
});
