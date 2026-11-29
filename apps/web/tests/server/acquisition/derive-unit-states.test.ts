import { describe, expect, it } from 'vitest';
import {
  chapterUnitsFor,
  deriveUnitStates,
  type DeriveInput,
} from '@/server/acquisition/series-acquisition';
import type {
  ChapterRow,
  DownloadRow,
  LibraryFileRow,
  ReleaseRow,
  VolumeRow,
} from '@/server/db/schema';

const NOW = new Date('2026-06-01T00:00:00Z');

function vols(lo: number, hi: number, owned: number[] = []): DeriveInput['units'] {
  const out: DeriveInput['units'] = [];
  for (let n = lo; n <= hi; n++) {
    out.push({ id: n * 10, number: n, releaseDate: null, owned: owned.includes(n) });
  }
  return out;
}

let seq = 0;
function dl(o: {
  status?: DownloadRow['status'];
  targetKind?: ReleaseRow['targetKind'];
  targetLow?: number | null;
  targetHigh?: number | null;
  progress?: number | null;
  bytes?: number;
  size?: number;
  addedAt?: Date;
  ref?: string;
}): { download: DownloadRow; release: ReleaseRow } {
  seq += 1;
  return {
    download: {
      id: seq,
      releaseId: seq,
      client: 'qbittorrent',
      clientRef: o.ref ?? `hash${seq}`,
      progress: o.progress ?? null,
      status: o.status ?? 'downloading',
      addedAt: o.addedAt ?? new Date('2026-05-30T00:00:00Z'),
      bytesDownloaded: o.bytes ?? 0,
      lastProgressAt: null,
    } as DownloadRow,
    release: {
      id: seq,
      title: `rel${seq}`,
      targetKind: o.targetKind ?? 'volume',
      targetLow: o.targetLow === undefined ? 1 : o.targetLow,
      targetHigh: o.targetHigh === undefined ? null : o.targetHigh,
      sizeBytes: o.size ?? 0,
    } as ReleaseRow,
  };
}

function input(o: Partial<DeriveInput> = {}): DeriveInput {
  return {
    seriesId: 1,
    granularity: 'volume',
    monitoring: 'all',
    units: vols(1, 3),
    downloads: [],
    live: new Map(),
    jobKinds: [],
    now: NOW,
    ...o,
  };
}

const states = (r: ReturnType<typeof deriveUnitStates>) => r.units.map((u) => u.state);

describe('deriveUnitStates', () => {
  it('owned beats a live download', () => {
    const r = deriveUnitStates(
      input({ units: vols(1, 2, [1]), downloads: [dl({ targetLow: 1 })] }),
    );
    expect(states(r)).toEqual(['owned', 'missing']);
    expect(r.counts).toEqual({ owned: 1, total: 2, inFlight: 1 });
  });

  it('completed and importing map to importing', () => {
    const r = deriveUnitStates(
      input({
        downloads: [
          dl({ status: 'completed', targetLow: 1 }),
          dl({ status: 'importing', targetLow: 2 }),
        ],
      }),
    );
    expect(states(r)).toEqual(['importing', 'importing', 'missing']);
    expect(r.jobs.importing).toBe(true);
  });

  it('downloading uses live progress then stored progress then bytes/size', () => {
    const live = new Map([['abc', { progress: 0.9, speedBps: 100, etaSeconds: 5 }]]);
    const a = deriveUnitStates(
      input({ downloads: [dl({ targetLow: 1, progress: 0.4, ref: 'ABC' })], live }),
    );
    expect(a.units[0]!.progress).toBe(0.9);
    expect(a.units[0]!.speedBps).toBe(100);
    expect(a.units[0]!.etaSeconds).toBe(5);
    const b = deriveUnitStates(input({ downloads: [dl({ targetLow: 1, progress: 0.4 })] }));
    expect(b.units[0]!.progress).toBe(0.4);
    expect(b.units[0]!.speedBps).toBeNull();
    const c = deriveUnitStates(input({ downloads: [dl({ targetLow: 1, bytes: 25, size: 100 })] }));
    expect(c.units[0]!.progress).toBe(0.25);
  });

  it('queued has no progress', () => {
    const r = deriveUnitStates(input({ downloads: [dl({ status: 'queued', targetLow: 1 })] }));
    expect(r.units[0]!.state).toBe('queued');
    expect(r.units[0]!.progress).toBeNull();
  });

  it('failed and superseded rows are ignored', () => {
    const r = deriveUnitStates(
      input({
        downloads: [
          dl({ status: 'failed', targetLow: 1 }),
          dl({ status: 'superseded', targetLow: 2 }),
          dl({ status: 'imported', targetLow: 3 }),
        ],
      }),
    );
    expect(states(r)).toEqual(['missing', 'missing', 'missing']);
    expect(r.counts.inFlight).toBe(0);
  });

  it('two downloads on one unit: most advanced wins', () => {
    const q = dl({ status: 'queued', targetLow: 1 });
    const d = dl({ status: 'downloading', targetLow: 1, progress: 0.2 });
    const r = deriveUnitStates(input({ downloads: [d, q] }));
    expect(r.units[0]!.state).toBe('downloading');
    expect(r.units[0]!.downloadId).toBe(d.download.id);
    const older = dl({ status: 'queued', targetLow: 2, addedAt: new Date('2026-05-01T00:00:00Z') });
    const newer = dl({ status: 'queued', targetLow: 2, addedAt: new Date('2026-05-20T00:00:00Z') });
    const r2 = deriveUnitStates(input({ downloads: [older, newer] }));
    expect(r2.units[1]!.downloadId).toBe(newer.download.id);
  });

  it('range target marks every covered volume', () => {
    const r = deriveUnitStates(
      input({
        units: vols(1, 5),
        downloads: [
          dl({
            status: 'downloading',
            targetKind: 'volume',
            targetLow: 2,
            targetHigh: 4,
            progress: 0.5,
          }),
        ],
      }),
    );
    expect(states(r)).toEqual(['missing', 'downloading', 'downloading', 'downloading', 'missing']);
    expect(r.units[1]!.progress).toBe(0.5);
    expect(r.counts.inFlight).toBe(1);
  });

  it('batch without range sets unitTargeting series and counts inFlight', () => {
    const r = deriveUnitStates(
      input({ downloads: [dl({ targetKind: 'batch', targetLow: null, targetHigh: null })] }),
    );
    expect(r.unitTargeting).toBe('series');
    expect(states(r)).toEqual(['missing', 'missing', 'missing']);
    expect(r.counts.inFlight).toBe(1);
  });

  it('chapter download on a volume series marks its parent volume', () => {
    const r = deriveUnitStates(
      input({
        units: vols(1, 2),
        chapters: [
          { number: 5, volumeId: 20 },
          { number: 6, volumeId: null },
        ],
        downloads: [
          dl({ targetKind: 'chapter', targetLow: 5 }),
          dl({ targetKind: 'chapter', targetLow: 6 }),
        ],
      }),
    );
    expect(states(r)).toEqual(['missing', 'downloading']);
    expect(r.unitTargeting).toBe('exact');
  });

  it('chapter series yields kind chapter', () => {
    const r = deriveUnitStates(
      input({
        granularity: 'chapter',
        units: [
          { id: 1, number: 1, releaseDate: null, owned: false },
          { id: 2, number: 2.5, releaseDate: null, owned: false },
        ],
        downloads: [
          dl({ targetKind: 'chapter', targetLow: 2, targetHigh: 3 }),
          dl({ targetKind: 'volume', targetLow: 1 }),
        ],
      }),
    );
    expect(r.units.map((u) => u.kind)).toEqual(['chapter', 'chapter']);
    expect(states(r)).toEqual(['missing', 'downloading']);
  });

  it('future releaseDate is upcoming', () => {
    const r = deriveUnitStates(
      input({
        units: [
          { id: 1, number: 1, releaseDate: '2026-12-01T00:00:00Z', owned: false },
          { id: 2, number: 2, releaseDate: '2026-01-01T00:00:00Z', owned: false },
        ],
      }),
    );
    expect(states(r)).toEqual(['upcoming', 'missing']);
  });

  it('monitoring none gives unmonitored never searching', () => {
    const r = deriveUnitStates(input({ monitoring: 'none', jobKinds: ['series_release_search'] }));
    expect(states(r)).toEqual(['unmonitored', 'unmonitored', 'unmonitored']);
    expect(r.jobs.searching).toBe(true);
  });

  it('searching only while series_release_search runs', () => {
    expect(states(deriveUnitStates(input({ jobKinds: ['series_release_search'] })))).toEqual([
      'searching',
      'searching',
      'searching',
    ]);
    const r = deriveUnitStates(input({ jobKinds: ['metadata_hydrate'] }));
    expect(states(r)).toEqual(['missing', 'missing', 'missing']);
    expect(r.jobs).toEqual({ searching: false, importing: false, hydrating: true });
  });
});

describe('deriveUnitStates on a chapter series', () => {
  // Volume 1 (id 100) holds chapters 1-2, volume 3 (id 300) holds chapters 5-6.
  const volumes = [
    { id: 100, number: 1 },
    { id: 200, number: 2 },
    { id: 300, number: 3 },
  ];
  const chapterUnits: DeriveInput['units'] = [
    { id: 1, number: 1, releaseDate: null, owned: false, volumeId: 100 },
    { id: 2, number: 2, releaseDate: null, owned: false, volumeId: 100 },
    { id: 3, number: 3, releaseDate: null, owned: false, volumeId: 200 },
    { id: 5, number: 5, releaseDate: null, owned: false, volumeId: 300 },
    { id: 6, number: 6, releaseDate: null, owned: false, volumeId: 300 },
    { id: 7, number: 7, releaseDate: null, owned: false, volumeId: null },
  ];

  it('a volume-range batch marks the chapters of the volumes in range', () => {
    const r = deriveUnitStates(
      input({
        granularity: 'chapter',
        units: chapterUnits,
        volumes,
        downloads: [dl({ targetKind: 'batch', targetLow: 1, targetHigh: 2 })],
      }),
    );
    expect(states(r)).toEqual([
      'downloading',
      'downloading',
      'downloading',
      'missing',
      'missing',
      'missing',
    ]);
  });

  it('a v03 volume release marks volume 3 chapters, not chapter 3', () => {
    const r = deriveUnitStates(
      input({
        granularity: 'chapter',
        units: chapterUnits,
        volumes,
        downloads: [dl({ targetKind: 'volume', targetLow: 3, targetHigh: 3 })],
      }),
    );
    expect(states(r)).toEqual([
      'missing',
      'missing',
      'missing',
      'downloading',
      'downloading',
      'missing',
    ]);
  });
});

describe('chapterUnitsFor (chapter ownership matches the Chapters tab)', () => {
  const vol = (id: number, number: number) => ({ id, number }) as VolumeRow;
  const ch = (id: number, numberSort: number, volumeId: number | null) =>
    ({ id, numberSort, numberText: String(numberSort), volumeId, releaseDate: null }) as ChapterRow;
  const file = (o: Partial<LibraryFileRow>) =>
    ({
      id: 1,
      path: '/x',
      volumeId: null,
      chapterId: null,
      bundledChapterIdsJson: null,
      ...o,
    }) as LibraryFileRow;
  const chapters = [ch(1, 1, 10), ch(2, 2, 10), ch(3, 3, 20), ch(4, 4, 20), ch(5, 5, null)];
  const volumes = [vol(10, 1), vol(20, 2)];

  it('chapters at or below ownedThroughChapter are owned', () => {
    const units = chapterUnitsFor({ chapters, volumes, files: [], ownedThroughChapter: 2 });
    expect(units.map((u) => u.owned)).toEqual([true, true, false, false, false]);
    const r = deriveUnitStates(input({ granularity: 'chapter', units }));
    expect(r.counts.owned).toBe(2);
  });

  it('chapters inside a volume file (plain or bundled) are owned', () => {
    const files = [
      file({ id: 1, volumeId: 10 }),
      file({ id: 2, volumeId: 20, bundledChapterIdsJson: JSON.stringify([3]) }),
      file({ id: 3, chapterId: 5 }),
    ];
    const units = chapterUnitsFor({ chapters, volumes, files, ownedThroughChapter: null });
    expect(units.map((u) => u.owned)).toEqual([true, true, true, false, true]);
    const r = deriveUnitStates(input({ granularity: 'chapter', units }));
    expect(r.counts.owned).toBe(4);
  });

  describe('future monitoring', () => {
    const fut = (floor: number | null, o: Partial<DeriveInput> = {}) =>
      deriveUnitStates(
        input({ monitoring: 'future', futureFloor: floor, units: vols(1, 12, [3]), ...o }),
      );

    it('units at or below the floor are unmonitored, above it missing', () => {
      const r = fut(10);
      expect(states(r).slice(0, 10)).toEqual(
        Array.from({ length: 10 }, (_, i) => (i === 2 ? 'owned' : 'unmonitored')),
      );
      expect(states(r).slice(10)).toEqual(['missing', 'missing']);
      expect(r.monitoring).toBe('future');
      expect(r.futureFloor).toBe(10);
    });

    it('above-floor units are searching while a search job runs', () => {
      const r = fut(10, { jobKinds: ['series_release_search'] });
      expect(states(r).slice(10)).toEqual(['searching', 'searching']);
    });

    it('a null floor leaves every non-owned unit unmonitored', () => {
      const r = fut(null);
      expect(states(r)).toEqual(
        Array.from({ length: 12 }, (_, i) => (i === 2 ? 'owned' : 'unmonitored')),
      );
      expect(r.futureFloor).toBeNull();
    });

    it('a live download at or below the floor keeps its live state', () => {
      const r = fut(10, { downloads: [dl({ targetLow: 5 })] });
      expect(r.units[4]!.state).toBe('downloading');
      expect(r.units[3]!.state).toBe('unmonitored');
    });

    it('compares fractional chapter numbers against the floor', () => {
      const units = [10, 10.5, 11].map((n, i) => ({
        id: i + 1,
        number: n,
        releaseDate: null,
        owned: false,
      }));
      const r = fut(10.5, { granularity: 'chapter', units });
      expect(states(r)).toEqual(['unmonitored', 'unmonitored', 'missing']);
    });

    it('other monitoring modes report null floor', () => {
      const r = deriveUnitStates(input({ futureFloor: 5 }));
      expect(r.futureFloor).toBeNull();
      expect(r.monitoring).toBe('all');
    });
  });

  it('an active import job sets jobs.importing without a download', () => {
    expect(deriveUnitStates(input({ jobKinds: ['import'] })).jobs.importing).toBe(true);
    expect(deriveUnitStates(input()).jobs.importing).toBe(false);
  });
});
