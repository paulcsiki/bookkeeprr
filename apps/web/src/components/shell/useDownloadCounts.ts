'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-fetch';

/** The shape of `GET /api/downloads/counts`. */
export type DownloadCounts = { active: number; failed: number; failedRecent: number };

/** Poll the lightweight download counters that drive the Activity nav badge. */
export function useDownloadCounts(): UseQueryResult<DownloadCounts, Error> {
  return useQuery<DownloadCounts, Error>({
    queryKey: ['downloads', 'counts'],
    queryFn: async () => {
      const r = await apiFetch('/api/downloads/counts');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as DownloadCounts;
    },
    refetchInterval: 10_000,
  });
}
