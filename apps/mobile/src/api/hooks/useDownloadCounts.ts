import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';
import { useIsOnline } from '@/state/connectivityStore';
import { useAppActive } from '@/lib/useAppActive';

export const DownloadCounts = z.object({
  active: z.number(),
  failed: z.number(),
  failedRecent: z.number(),
});
export type DownloadCounts = z.infer<typeof DownloadCounts>;

const POLL_MS = 10_000;
const ERROR_POLL_MS = 60_000;

/**
 * Polling cadence for the counts query: stop for good on a 404 (an older
 * server without the route), back off while any other error persists, and
 * poll normally otherwise.
 */
export function downloadCountsInterval(status: string, error: unknown): number | false {
  if (status !== 'error') return POLL_MS;
  if (error instanceof ApiError && error.status === 404) return false;
  return ERROR_POLL_MS;
}

/**
 * Header counts for the Activity tab badge. Polls only while the device is
 * online and the app is in the foreground. Callers hide the badge while the
 * query is in error.
 */
export function useDownloadCounts() {
  const { state, signOut } = useAuth();
  const online = useIsOnline();
  const appActive = useAppActive();
  return useQuery({
    enabled: state.status === 'authenticated' && online && appActive,
    queryKey: ['downloads', 'counts'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return DownloadCounts.parse(await client.get('/api/downloads/counts'));
    },
    refetchInterval: (query) => downloadCountsInterval(query.state.status, query.state.error),
    refetchIntervalInBackground: false,
    retry: false,
  });
}
