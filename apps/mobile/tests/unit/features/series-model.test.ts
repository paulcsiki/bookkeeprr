import {
  buildReadCta,
  chapterGroups,
  detailFacts,
  focusQuery,
  holdings,
  isSingleItem,
  kindLabel,
  mergeReleases,
  reasonLabel,
  releaseTarget,
  unitLabel,
  unitsFor,
  volumeState,
} from '@/features/series/model';
import { settingsMonitoring, settingsPatch } from '@/features/series/SettingsTab';
import type {
  ContinueReadingItem,
  LiveSearchResult,
  SeriesChapter,
  SeriesDetail,
  StoredRelease,
  Volume,
} from '@/api/schemas';

function vol(n: number, over: Partial<Volume> = {}): Volume {
  return {
    id: n,
    number: n,
    title: null,
    status: 'wanted',
    publishedAt: null,
    coverUrl: null,
    libraryFileId: null,
    read: 'unread',
    ...over,
  };
}

function series(over: Partial<SeriesDetail> = {}): SeriesDetail {
  return {
    id: 1,
    title: 'Vinland Saga',
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 3,
    downloaded: 2,
    groupId: null,
    groupPath: '',
    description: null,
    author: 'Makoto Yukimura',
    startYear: 2005,
    hydrating: false,
    volumesList: [
      vol(1, { status: 'imported', libraryFileId: 101, read: 'finished' }),
      vol(2, { status: 'imported', libraryFileId: 102 }),
      vol(3),
    ],
    ...over,
  };
}

function chapter(n: number, over: Partial<SeriesChapter> = {}): SeriesChapter {
  return {
    id: n,
    number: String(n),
    numberSort: n,
    title: `Chapter ${n}`,
    released: null,
    volumeNumber: null,
    present: false,
    downloading: false,
    loose: false,
    read: false,
    fileId: null,
    ...over,
  };
}

describe('units and labels are content-type aware', () => {
  it('names the unit per type', () => {
    expect(unitsFor('comic').tab).toBe('Issues');
    expect(unitsFor('ebook').tab).toBe('Books');
    expect(unitsFor('manga').tab).toBe('Volumes');
    expect(unitLabel('comic', 4)).toBe('#4');
    expect(unitLabel('novel', 2)).toBe('Vol. 2');
  });

  it('treats audiobooks and one-book ebooks as single items', () => {
    expect(isSingleItem(series({ contentType: 'audio', volumes: 1 }))).toBe(true);
    expect(isSingleItem(series({ contentType: 'ebook', volumes: 1, totalVolumes: 1 }))).toBe(true);
    expect(isSingleItem(series({ contentType: 'ebook', volumes: 7, totalVolumes: 7 }))).toBe(false);
    expect(isSingleItem(series())).toBe(false);
  });

  it('builds the kind label', () => {
    expect(kindLabel(series({ totalVolumes: 19 }), false)).toBe('19 volumes');
    // Comics count ComicVine issues (`totalChapters`), not trades, and say "issues".
    expect(
      kindLabel(
        series({
          contentType: 'comic',
          granularity: 'chapter',
          totalVolumes: 3,
          totalChapters: 412,
        }),
        false,
      ),
    ).toBe('412 issues');
    expect(kindLabel(series({ contentType: 'comic', totalChapters: null }), false)).toBe('Issues');
    expect(kindLabel(series({ granularity: 'chapter', totalChapters: 78 }), false)).toBe(
      '78 chapters',
    );
    // Single items state a fact, not the type again (the pill already says it).
    expect(kindLabel(series({ contentType: 'audio', runtimeMinutes: 970 }), true)).toBe(
      '16 h 10 min',
    );
    expect(kindLabel(series({ contentType: 'ebook', pageCount: 312 }), true)).toBe('312 pages');
    expect(kindLabel(series({ contentType: 'audio' }), true)).toBeNull();
    expect(kindLabel(series({ contentType: 'ebook', pageCount: null }), true)).toBeNull();
  });

  it('focuses indexer queries on one unit', () => {
    expect(focusQuery('Vinland Saga', 'manga', 'volume', 3)).toBe('Vinland Saga v03');
    expect(focusQuery('Saga', 'comic', 'volume', 3)).toBe('Saga #3');
    expect(focusQuery('One Piece', 'manga', 'chapter', '1100')).toBe('One Piece 1100');
  });
});

describe('on disk vs missing', () => {
  it('maps volume states', () => {
    expect(volumeState(vol(1, { status: 'imported', libraryFileId: 1 }))).toBe('owned');
    expect(volumeState(vol(1, { status: 'downloading' }))).toBe('downloading');
    expect(volumeState(vol(1, { status: 'unaired' }))).toBe('upcoming');
    expect(volumeState(vol(1))).toBe('missing');
  });

  it('counts holdings for volume series (missing excludes downloading and upcoming)', () => {
    const s = series({
      volumesList: [
        vol(1, { status: 'imported', libraryFileId: 1 }),
        vol(2, { status: 'downloading' }),
        vol(3, { status: 'unaired' }),
        vol(4),
      ],
      downloaded: 1,
      files: { count: 1, sizeBytes: 10, format: 'CBZ' },
    });
    expect(holdings(s, false, undefined)).toEqual({
      owned: 1,
      total: 4,
      missing: 1,
      nothing: false,
    });
  });

  it('counts chapters for chapter-based series', () => {
    const s = series({
      granularity: 'chapter',
      downloaded: 0,
      files: { count: 2, sizeBytes: 1, format: null },
    });
    const chs = [
      chapter(1, { present: true }),
      chapter(2, { present: true }),
      chapter(3),
      chapter(4, { downloading: true }),
    ];
    expect(holdings(s, false, chs)).toEqual({ owned: 2, total: 4, missing: 1, nothing: false });
  });

  it('nothing on disk', () => {
    const s = series({
      downloaded: 0,
      files: { count: 0, sizeBytes: 0, format: null },
      volumesList: [vol(1)],
    });
    expect(holdings(s, false, undefined).nothing).toBe(true);
  });
});

describe('read CTA', () => {
  const progress = (over: Partial<ContinueReadingItem>): ContinueReadingItem => ({
    id: 1,
    readableKey: 'page:file:102',
    seriesId: 1,
    volumeId: 2,
    libraryFileId: 102,
    contentType: 'manga',
    position: 0.4,
    locatorJson: '{}',
    finished: false,
    updatedAt: 0,
    title: null,
    coverUrl: null,
    volumeNumber: 2,
    ...over,
  });

  it('resumes with position and percent', () => {
    const cta = buildReadCta(series(), false, [progress({})]);
    expect(cta).toEqual({
      label: 'Continue reading',
      detail: 'Vol. 2 · 40%',
      pct: 40,
      params: { fileId: '102' },
    });
  });

  it('starts the first item on disk when nothing is read yet', () => {
    const s = series({
      volumesList: [
        vol(1, { status: 'imported', libraryFileId: 101 }),
        vol(2, { status: 'imported', libraryFileId: 102 }),
      ],
    });
    expect(buildReadCta(s, false, [])).toMatchObject({
      label: 'Read',
      detail: 'Vol. 1',
      params: { fileId: '101' },
    });
  });

  it('skips finished volumes: opens the first unfinished after the furthest finished', () => {
    const s = series({
      volumesList: [
        vol(1, { status: 'imported', libraryFileId: 101 }),
        vol(2, { status: 'imported', libraryFileId: 102, read: 'finished' }),
        vol(3, { status: 'imported', libraryFileId: 103 }),
      ],
    });
    expect(buildReadCta(s, false, [])).toMatchObject({
      detail: 'Vol. 3',
      params: { fileId: '103' },
    });
  });

  it('opens the volume in progress even without a Continue item', () => {
    const s = series({
      volumesList: [
        vol(1, { status: 'imported', libraryFileId: 101 }),
        vol(2, { status: 'imported', libraryFileId: 102, read: 'reading' }),
      ],
    });
    expect(buildReadCta(s, false, [])).toMatchObject({
      detail: 'Vol. 2',
      params: { fileId: '102' },
    });
  });

  it('audiobooks Listen by volume without repeating the runtime', () => {
    const s = series({
      contentType: 'audio',
      runtimeMinutes: 970,
      volumes: 1,
      volumesList: [vol(7, { status: 'imported', libraryFileId: 70 })],
    });
    // The runtime is the header fact; the button doesn't repeat it.
    expect(buildReadCta(s, true, [])).toEqual({
      label: 'Listen',
      detail: 'Start from the beginning',
      pct: null,
      params: { volumeId: '7' },
    });
    expect(
      buildReadCta(s, true, [progress({ readableKey: 'audio:vol:7', seriesId: 1, position: 0.5 })])
        ?.label,
    ).toBe('Continue listening');
  });

  it('has no CTA when nothing is on disk', () => {
    expect(buildReadCta(series({ volumesList: [vol(1)] }), false, [])).toBeNull();
  });
});

describe('details', () => {
  it('lists per-type facts', () => {
    const keys = (s: SeriesDetail) => detailFacts(s).map((f) => f.k);
    expect(keys(series({ contentType: 'audio' }))).toContain('Narrator');
    expect(keys(series({ contentType: 'comic' }))).toContain('Publisher');
    expect(keys(series({ contentType: 'ebook' }))).toContain('ISBN');
    expect(keys(series())).toContain('AniList ID');
  });

  it('a comic counts issues, not trades', () => {
    const comic = series({ contentType: 'comic', totalVolumes: 3, volumes: 3, totalChapters: 412 });
    expect(detailFacts(comic).find((f) => f.k === 'Issues')!.v).toBe('412');
  });
});

describe('chapter groups', () => {
  const chs = [
    chapter(1, { volumeNumber: 1, present: true, read: true }),
    chapter(2, { volumeNumber: 1, present: true }),
    chapter(3, { volumeNumber: 2 }),
    chapter(4, { volumeNumber: null, present: true }),
  ];
  it('groups by volume, newest first, loose chapters on top', () => {
    const g = chapterGroups(chs, 'all', 'manga');
    expect(g.map((x) => x.label)).toEqual(['Not in a volume yet', 'Volume 2', 'Volume 1']);
    expect(g[2]!.items.map((c) => c.number)).toEqual(['2', '1']);
  });
  it('filters unread and not on disk, honouring optimistic read flags', () => {
    expect(chapterGroups(chs, 'missing', 'manga').flatMap((g) => g.items.map((c) => c.id))).toEqual(
      [3],
    );
    const unread = chapterGroups(chs, 'unread', 'manga', new Map([[2, true]]));
    expect(unread.flatMap((g) => g.items.map((c) => c.id)).sort()).toEqual([3, 4]);
  });
});

describe('releases', () => {
  const stored = (over: Partial<StoredRelease>): StoredRelease => ({
    id: 9,
    title: 'Vinland Saga v28',
    targetKind: 'volume',
    targetLow: 28,
    targetHigh: 28,
    sizeBytes: 100,
    seeders: 5,
    publishedAt: '2026-01-01T00:00:00Z',
    score: 90,
    rejectionReason: null,
    ownership: 'none',
    indexerName: 'Nyaa',
    indexerKind: 'torznab',
    suwayomiStale: false,
    ...over,
  });
  const live = (over: Partial<LiveSearchResult>): LiveSearchResult => ({
    item: {
      guid: 'g',
      title: 'Vinland Saga v29',
      link: 'magnet:',
      seeders: 20,
      leechers: 0,
      sizeBytes: 10,
      publishedAt: '2026-01-02T00:00:00Z',
      indexerId: 1,
      indexerName: 'Nyaa',
    },
    parsed: { targetKind: 'volume', targetLow: 29, targetHigh: 29 },
    matchResult: { matches: false, reason: 'language' },
    ownership: 'none',
    releaseId: null,
    ...over,
  });

  it('labels targets', () => {
    expect(releaseTarget('manga', 'batch', 1, 5)).toBe('Vols. 1-5');
    expect(releaseTarget('comic', 'volume', 4, 4)).toBe('#4');
    expect(releaseTarget('manga', 'chapter', 12, null)).toBe('Ch. 12');
    expect(releaseTarget('manga', 'volume', null, null)).toBeNull();
  });

  it('merges live and stored, dedups by release id, matches first', () => {
    const rows = mergeReleases(
      'manga',
      [stored({ id: 9 }), stored({ id: 10, score: 60 })],
      [
        live({}),
        live({
          item: { ...live({}).item, guid: 'h', seeders: 1 },
          releaseId: 10,
          matchResult: { matches: true, score: 70 },
        }),
      ],
    );
    // Release 10 appears once (from the live search, now a match); matches are
    // sorted by score, the non-match goes last.
    expect(rows.map((r) => r.key)).toEqual(['cached:9', 'live:1:h', 'live:1:g']);
    expect(rows[rows.length - 1]!.reason).toBe('language');
    expect(rows.find((r) => r.reason === 'language')!.target).toBe('Vol. 29');
  });

  it('a stored rejected release is not a matcher verdict', () => {
    const rows = mergeReleases(
      'manga',
      [
        stored({
          id: 9,
          score: 95,
          rejectedAt: '2026-01-03T00:00:00Z',
          rejectionReason: 'stalled 2 times',
        }),
        stored({ id: 10, score: 60 }),
      ],
      null,
    );
    // Shown under "Matches only" (reason null), after the releases that were not rejected.
    expect(rows.map((r) => r.key)).toEqual(['cached:10', 'cached:9']);
    expect(rows[1]!.reason).toBeNull();
    expect(rows[1]!.rejected).toBe('stalled 2 times');
    expect(rows[0]!.rejected).toBeNull();
  });

  it('labels every matcher reason the server sends', () => {
    expect(reasonLabel('insufficient-seeders')).toBe('Fewer seeders than the minimum');
    expect(reasonLabel('rejected')).toBe('Rejected after an earlier failed download');
  });

  it('marks stale Suwayomi releases', () => {
    const [r] = mergeReleases(
      'manga',
      [stored({ indexerKind: 'suwayomi', suwayomiStale: true })],
      null,
    );
    expect(r!.stale).toBe(true);
    expect(r!.indexer).toBe('Suwayomi');
  });
});

describe('settings patch', () => {
  it('sends only edited fields', () => {
    const base = {
      monitoring: 'all' as const,
      rootPath: '/m/a',
      granularity: 'volume' as const,
      qualityProfileId: 1,
      terms: ['a'],
    };
    expect(settingsPatch(base, base)).toEqual({});
    expect(settingsPatch(base, { ...base, monitoring: 'none', terms: ['a', 'b'] })).toEqual({
      monitoring: 'none',
      extraSearchTermsJson: '["a","b"]',
    });
  });
});

// MD2-7: a single book stored as Missing only (or Future only) before the
// All / None rule still gets a checked radio.
describe('settings monitoring for single books', () => {
  it.each([
    ['ebook', 'missing', 'all'],
    ['audio', 'future', 'none'],
    ['ebook', 'all', 'all'],
    ['manga', 'missing', 'missing'],
  ] as const)('%s stored %s shows %s', (contentType, monitoring, shown) => {
    expect(settingsMonitoring(series({ contentType, monitoring }))).toBe(shown);
  });
});
