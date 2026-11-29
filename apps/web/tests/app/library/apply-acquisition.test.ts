import { describe, expect, it } from 'vitest';
import type { VolumeRow } from '@/server/db/schema';
import type { AcquisitionUnit, SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import { applyAcquisition, buildVolumeTiles } from '@/app/(app)/library/[id]/view-model';
import { isActive } from '@/app/(app)/library/[id]/useSeriesAcquisition';

const vol = (n: number): VolumeRow =>
  ({
    id: 100 + n,
    seriesId: 1,
    number: n,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as unknown as VolumeRow;

const unit = (number: number, over: Partial<AcquisitionUnit>): AcquisitionUnit => ({
  unitId: 100 + number,
  kind: 'volume',
  number,
  state: 'missing',
  progress: null,
  speedBps: null,
  etaSeconds: null,
  releaseTitle: null,
  client: null,
  downloadId: null,
  updatedAt: null,
  ...over,
});

const acq = (
  units: AcquisitionUnit[],
  over: Partial<SeriesAcquisition> = {},
): SeriesAcquisition => ({
  seriesId: 1,
  unitTargeting: 'exact',
  seriesDownloads: 0,
  monitoring: 'all',
  futureFloor: null,
  jobs: { searching: false, importing: false, hydrating: false },
  units,
  counts: { owned: 0, total: units.length, inFlight: 0 },
  ...over,
});

function tiles(owned: number[] = []) {
  return buildVolumeTiles({
    contentType: 'manga',
    volumes: [vol(1), vol(2), vol(3), vol(4), vol(5)],
    files: owned.map(
      (n) =>
        ({ id: n, seriesId: 1, volumeId: 100 + n, chapterId: null, path: `/x/${n}.cbz` }) as never,
    ),
  });
}

describe('applyAcquisition', () => {
  it('buildVolumeTiles defaults the live fields to null', () => {
    const t = tiles()[0]!;
    expect(t.speedBps).toBeNull();
    expect(t.etaSeconds).toBeNull();
    expect(t.client).toBeNull();
  });

  it('applyAcquisition maps states by volume number', () => {
    const out = applyAcquisition(
      tiles(),
      acq([
        unit(1, { state: 'searching' }),
        unit(2, { state: 'queued', client: 'rtorrent' }),
        unit(3, {
          state: 'downloading',
          progress: 0.42,
          speedBps: 2_097_152,
          etaSeconds: 90,
          client: 'qbittorrent',
        }),
        unit(4, { state: 'importing', progress: 1 }),
        unit(5, { state: 'unmonitored' }),
        unit(3, { kind: 'chapter', state: 'missing' }),
      ]),
    );
    expect(out.map((t) => t.state)).toEqual([
      'searching',
      'queued',
      'downloading',
      'importing',
      'unmonitored',
    ]);
    expect(out[1]!.client).toBe('rtorrent');
    expect(out[2]).toMatchObject({
      dlPct: 42,
      speedBps: 2_097_152,
      etaSeconds: 90,
      client: 'qbittorrent',
    });
    expect(out[3]!.dlPct).toBe(100);
  });

  it('matches units to tiles by unit id, not by number', () => {
    // unit for volume id 103 carries a stale number; a unit with number 1 but a
    // foreign id must not land on tile 1
    const out = applyAcquisition(
      tiles(),
      acq([
        unit(3, { number: 99, state: 'downloading', progress: 0.5 }),
        unit(1, { unitId: 999, state: 'queued' }),
      ]),
    );
    expect(out.map((t) => t.state)).toEqual([
      'missing',
      'missing',
      'downloading',
      'missing',
      'missing',
    ]);
  });

  it('keeps owned tiles owned', () => {
    const out = applyAcquisition(
      tiles([2]),
      acq([unit(2, { state: 'downloading', progress: 0.1 })]),
    );
    expect(out[1]!.state).toBe('owned');
    expect(out[1]!.file).not.toBeNull();
  });

  it('no-op without data', () => {
    const base = tiles([1]);
    expect(applyAcquisition(base, undefined)).toEqual(base);
    // series-wide targeting: unlisted units keep their server-rendered state
    const out = applyAcquisition(
      base,
      acq([unit(3, { state: 'downloading', progress: 0.5 })], { unitTargeting: 'series' }),
    );
    expect(out.map((t) => t.state)).toEqual([
      'owned',
      'missing',
      'downloading',
      'missing',
      'missing',
    ]);
  });
});

describe('isActive', () => {
  it('isActive true when inFlight > 0 or any job flag', () => {
    expect(isActive(undefined)).toBe(false);
    expect(isActive(acq([]))).toBe(false);
    expect(isActive(acq([], { counts: { owned: 0, total: 0, inFlight: 1 } }))).toBe(true);
    for (const k of ['searching', 'importing', 'hydrating'] as const) {
      expect(
        isActive(
          acq([], { jobs: { searching: false, importing: false, hydrating: false, [k]: true } }),
        ),
      ).toBe(true);
    }
  });
});
