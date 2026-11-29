import { renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError } from '@/api/client';
import { SeriesAcquisition } from '@/api/schemas';
import { acquisitionInterval, useRefreshWhenNewlyOwned } from '@/api/hooks/useSeriesAcquisition';

const base = {
  seriesId: 7,
  unitTargeting: 'exact' as const,
  jobs: { searching: false, importing: false, hydrating: false },
  units: [] as unknown[],
  counts: { owned: 0, total: 0, inFlight: 0 },
};
const parse = (o: object) => SeriesAcquisition.parse({ ...base, ...o });

test('interval: 3s in flight, 30s idle, false on 404, 60s on other errors', () => {
  expect(
    acquisitionInterval(parse({ counts: { owned: 0, total: 1, inFlight: 1 } }), 'success', null),
  ).toBe(3000);
  expect(
    acquisitionInterval(
      parse({ jobs: { searching: true, importing: false, hydrating: false } }),
      'success',
      null,
    ),
  ).toBe(3000);
  expect(acquisitionInterval(parse({}), 'success', null)).toBe(30000);
  expect(acquisitionInterval(undefined, 'pending', null)).toBe(30000);
  expect(acquisitionInterval(undefined, 'error', new ApiError(404, null, 'nf'))).toBe(false);
  expect(acquisitionInterval(undefined, 'error', new ApiError(500, null, 'x'))).toBe(60000);
  expect(acquisitionInterval(undefined, 'error', new Error('net'))).toBe(60000);
});

test('schema accepts a response without monitoring/futureFloor/seriesDownloads', () => {
  const r = parse({
    units: [{ unitId: 1, kind: 'volume', number: 1, state: 'downloading', progress: 0.5 }],
  });
  expect(r.monitoring).toBeUndefined();
  expect(r.futureFloor).toBeUndefined();
  expect(r.units[0]!.speedBps).toBeNull();
});

test('newly owned triggers one invalidation, not one per poll', async () => {
  const qc = new QueryClient();
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const acq = (state: string) =>
    parse({ units: [{ unitId: 5, kind: 'volume', number: 1, state }] });
  const { rerender } = await renderHook(
    ({ a }: { a: SeriesAcquisition }) => useRefreshWhenNewlyOwned('7', a),
    { wrapper, initialProps: { a: acq('downloading') } },
  );
  expect(spy).not.toHaveBeenCalled();
  await rerender({ a: acq('owned') });
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series', 7], exact: true });
  await rerender({ a: acq('owned') });
  await rerender({ a: acq('owned') });
  expect(spy).toHaveBeenCalledTimes(1);
});

test('a newly owned chapter also refetches the chapter list', async () => {
  const qc = new QueryClient();
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const acq = (state: string) =>
    parse({ units: [{ unitId: 12, kind: 'chapter', number: 12, state }] });
  const { rerender } = await renderHook(
    ({ a }: { a: SeriesAcquisition }) => useRefreshWhenNewlyOwned('7', a),
    { wrapper, initialProps: { a: acq('downloading') } },
  );
  await rerender({ a: acq('owned') });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series', 7], exact: true });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series-chapters', 7] });
  expect(spy).toHaveBeenCalledTimes(2);
});

test('a newly owned volume does not refetch the chapter list', async () => {
  const qc = new QueryClient();
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const acq = (state: string) =>
    parse({ units: [{ unitId: 3, kind: 'volume', number: 3, state }] });
  const { rerender } = await renderHook(
    ({ a }: { a: SeriesAcquisition }) => useRefreshWhenNewlyOwned('7', a),
    { wrapper, initialProps: { a: acq('downloading') } },
  );
  await rerender({ a: acq('owned') });
  expect(spy).not.toHaveBeenCalledWith({ queryKey: ['series-chapters', 7] });
});

test('schema tolerates an unknown unit kind and targeting mode', () => {
  const r = parse({
    unitTargeting: 'bundle',
    units: [
      { unitId: 1, kind: 'issue-arc', number: 1, state: 'owned' },
      { unitId: 2, kind: 'volume', number: 2, state: 'queued' },
    ],
  });
  expect(r.unitTargeting).toBe('exact');
  expect(r.units.map((u) => u.kind)).toEqual(['other', 'volume']);
});
