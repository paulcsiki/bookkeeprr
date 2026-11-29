import { describe, expect, it } from 'vitest';
import { suwayomiChapterTargets, pickSuwayomiReleases } from '@/server/auto-grab/suwayomi';
import type { SeriesRow, ReleaseRow } from '@/server/db/schema';

function series(over: Partial<SeriesRow> = {}): SeriesRow {
  return {
    id: 1,
    titleEnglish: 'Test',
    status: 'releasing',
    totalVolumes: null,
    rootPath: '/x',
    monitoring: 'all',
    granularity: 'chapter',
    ownedThroughChapter: null,
    ...over,
  } as SeriesRow;
}

function release(id: number, n: number, score: number): ReleaseRow {
  return {
    id,
    seriesId: 1,
    indexerId: 9,
    indexerGuid: `suwayomi:7:${id}`,
    title: `t${id}`,
    link: `suwayomi:7:${id}`,
    targetKind: 'chapter',
    targetLow: n,
    targetHigh: n,
    groupName: null,
    language: 'en',
    sizeBytes: 0,
    seeders: 0,
    leechers: 0,
    publishedAt: new Date(),
    score,
  } as ReleaseRow;
}

type Ch = { numberSort: number; volumeId: number | null; volumeNumber: number | null };

function range(lo: number, hi: number, vol: number | null): Ch[] {
  const out: Ch[] = [];
  for (let n = lo; n <= hi; n++) {
    out.push({ numberSort: n, volumeId: vol === null ? null : 100 + vol, volumeNumber: vol });
  }
  return out;
}

const empty = (): Set<number> => new Set<number>();

function base(over: Partial<Parameters<typeof suwayomiChapterTargets>[0]> = {}) {
  return {
    series: series(),
    chapters: [] as Ch[],
    ownedVolumeNumbers: empty(),
    ownedChapterNumbers: empty(),
    torrentCoveredVolumes: empty(),
    torrentCoveredChapters: empty(),
    activeChapterNumbers: empty(),
    ...over,
  };
}

describe('suwayomiChapterTargets - chapter granularity', () => {
  it('excludes owned, torrent-covered and active chapters', () => {
    const t = suwayomiChapterTargets(
      base({
        chapters: range(1, 8, null),
        ownedChapterNumbers: new Set([1, 2]),
        torrentCoveredChapters: new Set([5]),
        activeChapterNumbers: new Set([7]),
      }),
    );
    expect(t).toEqual([3, 4, 6, 8]);
  });

  it('future monitoring only targets chapters above the floor', () => {
    const t = suwayomiChapterTargets(
      base({
        series: series({ monitoring: 'future', futureFloor: 6 }),
        chapters: range(1, 10, null),
        ownedChapterNumbers: new Set([3, 6]),
      }),
    );
    expect(t).toEqual([7, 8, 9, 10]);
  });

  it('future monitoring with a null floor targets nothing', () => {
    const t = suwayomiChapterTargets(
      base({
        series: series({ monitoring: 'future', futureFloor: null }),
        chapters: range(1, 3, null),
      }),
    );
    expect(t).toEqual([]);
  });

  it('future floor compares fractional chapters correctly', () => {
    const t = suwayomiChapterTargets(
      base({
        series: series({ monitoring: 'future', futureFloor: 10 }),
        chapters: [
          { numberSort: 10, volumeId: null, volumeNumber: null },
          { numberSort: 10.5, volumeId: null, volumeNumber: null },
          { numberSort: 11, volumeId: null, volumeNumber: null },
        ],
      }),
    );
    expect(t).toEqual([10.5, 11]);
  });

  it('all and missing ignore the floor', () => {
    for (const monitoring of ['all', 'missing'] as const) {
      const t = suwayomiChapterTargets(
        base({ series: series({ monitoring, futureFloor: 2 }), chapters: range(1, 3, null) }),
      );
      expect(t).toEqual([1, 2, 3]);
    }
  });

  it('handles 10.5 as its own target', () => {
    const t = suwayomiChapterTargets(
      base({
        chapters: [
          { numberSort: 10, volumeId: null, volumeNumber: null },
          { numberSort: 10.5, volumeId: null, volumeNumber: null },
          { numberSort: 11, volumeId: null, volumeNumber: null },
        ],
        ownedChapterNumbers: new Set([10]),
      }),
    );
    expect(t).toEqual([10.5, 11]);
  });
});

describe('suwayomiChapterTargets - volume granularity', () => {
  const vs = series({ granularity: 'volume' });
  const mapped = [...range(1, 10, 1), ...range(11, 20, 2), ...range(21, 30, 3)];

  it('skips torrent-covered vol 2, targets uncovered vol 3 minus owned chapters', () => {
    const t = suwayomiChapterTargets(
      base({
        series: vs,
        chapters: mapped,
        ownedVolumeNumbers: new Set([1]),
        torrentCoveredVolumes: new Set([2]),
        ownedChapterNumbers: new Set([21, 25]),
      }),
    );
    expect(t).toEqual([22, 23, 24, 26, 27, 28, 29, 30]);
  });

  it('excludes active chapter 22', () => {
    const t = suwayomiChapterTargets(
      base({
        series: vs,
        chapters: mapped,
        ownedVolumeNumbers: new Set([1, 2]),
        activeChapterNumbers: new Set([22]),
      }),
    );
    expect(t).toEqual([21, 23, 24, 25, 26, 27, 28, 29, 30]);
  });

  it('includes unmapped tail chapters above the highest mapped chapter', () => {
    const chapters = [
      ...range(91, 100, 10),
      // An unmapped chapter BELOW the max mapped one is not a tail chapter.
      { numberSort: 50, volumeId: null, volumeNumber: null },
      ...range(101, 103, null),
    ];
    const t = suwayomiChapterTargets(
      base({ series: vs, chapters, ownedVolumeNumbers: new Set([10]) }),
    );
    expect(t).toEqual([101, 102, 103]);
  });

  it('returns [] when no chapter is mapped to a volume', () => {
    const t = suwayomiChapterTargets(base({ series: vs, chapters: range(1, 30, null) }));
    expect(t).toEqual([]);
  });

  it('future monitoring on a volume series compares the volume number with the floor', () => {
    // The floor of a volume series is a volume number: 3 known volumes -> floor 3.
    const t = suwayomiChapterTargets(
      base({
        series: series({ granularity: 'volume', monitoring: 'future', futureFloor: 3 }),
        chapters: [...mapped, ...range(31, 33, null)],
        ownedVolumeNumbers: new Set([2]),
        ownedChapterNumbers: new Set([24]),
      }),
    );
    // Chapters of volumes 1-3 are backlog; only the unmapped tail beyond vol 3 is new.
    expect(t).toEqual([31, 32, 33]);
  });

  it('future monitoring on a volume series keeps mapped chapters of volumes above the floor', () => {
    const t = suwayomiChapterTargets(
      base({
        series: series({ granularity: 'volume', monitoring: 'future', futureFloor: 2 }),
        chapters: [...mapped, ...range(31, 33, null)],
        ownedChapterNumbers: new Set([24]),
      }),
    );
    expect(t).toEqual([21, 22, 23, 25, 26, 27, 28, 29, 30, 31, 32, 33]);
  });

  it('floor 12 with ~130 chapters only targets chapters of volumes above 12', () => {
    const chapters: Ch[] = [];
    for (let v = 1; v <= 13; v++) chapters.push(...range(v * 10 - 9, v * 10, v));
    const t = suwayomiChapterTargets(
      base({
        series: series({ granularity: 'volume', monitoring: 'future', futureFloor: 12 }),
        chapters: [...chapters, ...range(131, 132, null)],
      }),
    );
    expect(t).toEqual([121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132]);
  });

  it('unmapped chapters are skipped while mapped volumes stop below the floor', () => {
    // Floor 12, but chapters are only mapped through volume 5: unmapped 51-110
    // may belong to backlog volumes 6-12.
    const chapters: Ch[] = [];
    for (let v = 1; v <= 5; v++) chapters.push(...range(v * 10 - 9, v * 10, v));
    const t = suwayomiChapterTargets(
      base({
        series: series({ granularity: 'volume', monitoring: 'future', futureFloor: 12 }),
        chapters: [...chapters, ...range(51, 110, null)],
      }),
    );
    expect(t).toEqual([]);
  });

  it('future monitoring on a chapter series compares chapter numbers', () => {
    const t = suwayomiChapterTargets(
      base({
        series: series({ granularity: 'chapter', monitoring: 'future', futureFloor: 27.5 }),
        chapters: range(1, 30, null),
      }),
    );
    expect(t).toEqual([28, 29, 30]);
  });
});

describe('pickSuwayomiReleases', () => {
  it('takes the higher-scored release when two cover the same chapter', () => {
    const picks = pickSuwayomiReleases([12], [release(1, 12, -1000), release(2, 12, -997)], 5);
    expect(picks.map((r) => r.id)).toEqual([2]);
  });

  it('takes at most `limit` picks, lowest numbers first', () => {
    const targets = [1, 2, 3, 4, 5, 6, 7, 8];
    const rels = [...targets].reverse().map((n) => release(n, n, -1000));
    const picks = pickSuwayomiReleases(targets, rels, 5);
    expect(picks.map((r) => r.targetLow)).toEqual([1, 2, 3, 4, 5]);
  });

  it('skips targets with no release and returns [] for a non-positive limit', () => {
    expect(pickSuwayomiReleases([1, 2, 3], [release(3, 3, -1000)], 5).map((r) => r.id)).toEqual([
      3,
    ]);
    expect(pickSuwayomiReleases([1], [release(1, 1, -1000)], 0)).toEqual([]);
  });
});
