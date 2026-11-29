'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { SUWAYOMI_KEYS, seriesReleasesKey, waitForJob } from './api';

/**
 * The one place a Suwayomi link mutation refreshes what depends on it. For a
 * series it invalidates the series' link, every link list/count and the series'
 * releases, and calls `router.refresh()` for the server-rendered props
 * (granularity, chapters).
 *
 * Confirm and manual link queue an indexer poll that can add releases or mark
 * the link broken; pass its `pollJobId` and the same refresh runs again once it
 * completes. That wait is fire and forget: the query client and router outlive
 * the component, so unmounting mid-poll is harmless, and a failed or slow poll
 * is ignored (the next scheduled poll catches up; a toast would be noise).
 *
 * Route every link mutation through this rather than invalidating ad hoc.
 */
export function useSuwayomiSeriesRefresh(): (
  seriesId: number,
  opts?: { pollJobId?: number | null },
) => void {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(
    (seriesId, opts) => {
      const run = (): void => {
        void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.seriesLink(seriesId) });
        void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.linksPrefix });
        void qc.invalidateQueries({ queryKey: seriesReleasesKey(seriesId) });
        router.refresh();
      };
      run();
      const jobId = opts?.pollJobId;
      if (jobId != null) {
        void waitForJob(jobId).then((r) => {
          if (r.outcome === 'completed') run();
        });
      }
    },
    [qc, router],
  );
}
