/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { AcquisitionUnit, SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import { useRefreshWhenNewlyOwned } from '@/app/(app)/library/[id]/useSeriesAcquisition';

const unit = (unitId: number, state: AcquisitionUnit['state']): AcquisitionUnit => ({
  unitId,
  kind: 'volume',
  number: unitId,
  state,
  progress: null,
  speedBps: null,
  etaSeconds: null,
  releaseTitle: null,
  client: null,
  downloadId: null,
  updatedAt: null,
});

const acq = (units: AcquisitionUnit[]): SeriesAcquisition => ({
  seriesId: 1,
  unitTargeting: 'exact',
  seriesDownloads: 0,
  monitoring: 'all',
  futureFloor: null,
  jobs: { searching: false, importing: false, hydrating: false },
  units,
  counts: { owned: 0, total: units.length, inFlight: 0 },
});

describe('useRefreshWhenNewlyOwned', () => {
  it('refreshes once when the first poll shows an import the server tiles miss', () => {
    const refresh = vi.fn();
    const serverOwned = new Set(['volume:1']);
    const { rerender } = renderHook(
      ({ data }: { data: SeriesAcquisition | undefined }) =>
        useRefreshWhenNewlyOwned(data, serverOwned, refresh),
      { initialProps: { data: acq([unit(1, 'owned'), unit(2, 'owned')]) } },
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    // a second, identical poll (new object) does not refresh again
    rerender({ data: acq([unit(1, 'owned'), unit(2, 'owned')]) });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh when the server tiles already show every owned unit', () => {
    const refresh = vi.fn();
    renderHook(() =>
      useRefreshWhenNewlyOwned(
        acq([unit(1, 'owned'), unit(2, 'downloading')]),
        new Set(['volume:1']),
        refresh,
      ),
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes again when a different unit becomes owned', () => {
    const refresh = vi.fn();
    const { rerender } = renderHook(
      ({ data }: { data: SeriesAcquisition | undefined }) =>
        useRefreshWhenNewlyOwned(data, new Set<string>(), refresh),
      { initialProps: { data: acq([unit(1, 'owned'), unit(2, 'missing')]) } },
    );
    rerender({ data: acq([unit(1, 'owned'), unit(2, 'owned')]) });
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
