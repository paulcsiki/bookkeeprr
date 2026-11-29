/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { VolumeRow } from '@/server/db/schema';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import {
  parseAcquisition,
  useSeriesAcquisition,
} from '@/app/(app)/library/[id]/useSeriesAcquisition';
import { applyAcquisition, buildVolumeTiles } from '@/app/(app)/library/[id]/view-model';

const vol = (n: number): VolumeRow =>
  ({
    id: 100 + n,
    seriesId: 1,
    number: n,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as unknown as VolumeRow;

describe('acquisition response guard', () => {
  it('rejects malformed bodies', () => {
    expect(parseAcquisition({})).toBeUndefined();
    expect(parseAcquisition(null)).toBeUndefined();
    expect(parseAcquisition({ units: [], counts: {}, jobs: null })).toBeUndefined();
    expect(parseAcquisition({ units: {}, counts: {}, jobs: {} })).toBeUndefined();
    const ok = { units: [], counts: { owned: 0, total: 0, inFlight: 0 }, jobs: {} };
    expect(parseAcquisition(ok)).toBe(ok);
  });

  it('a {} body leaves the tiles untouched without throwing', async () => {
    apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useSeriesAcquisition(1), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeUndefined();
    const tiles = buildVolumeTiles({ contentType: 'manga', volumes: [vol(1), vol(2)], files: [] });
    expect(applyAcquisition(tiles, result.current.data)).toBe(tiles);
  });
});
