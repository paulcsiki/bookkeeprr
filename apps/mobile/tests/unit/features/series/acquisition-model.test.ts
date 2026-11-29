import { applyAcquisition } from '@/features/series/model';
import { SeriesAcquisition } from '@/api/schemas';

const acq = SeriesAcquisition.parse({
  seriesId: 1,
  unitTargeting: 'exact',
  jobs: { searching: false, importing: false, hydrating: false },
  counts: { owned: 0, total: 2, inFlight: 1 },
  units: [
    {
      unitId: 10,
      kind: 'volume',
      number: 1,
      state: 'downloading',
      progress: 0.4,
      speedBps: 100,
      etaSeconds: 9,
      client: 'qbittorrent',
    },
    { unitId: 12, kind: 'volume', number: 3, state: 'owned' },
  ],
});

test('sets state by unitId and leaves unmatched units unchanged', () => {
  const units = [
    { id: 10, n: 1 },
    { id: 11, n: 2 },
  ];
  const out = applyAcquisition(units, acq);
  expect(out[0]).toMatchObject({
    id: 10,
    state: 'downloading',
    progress: 0.4,
    speedBps: 100,
    etaSeconds: 9,
    client: 'qbittorrent',
  });
  expect(out[1]).toBe(units[1]);
});

test('no acquisition returns the units as they are; owned-on-disk units are kept', () => {
  const units = [{ id: 10 }];
  expect(applyAcquisition(units, undefined)).toEqual(units);
  expect(applyAcquisition(units, acq, () => true)[0]).toBe(units[0]);
});
