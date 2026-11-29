import { useEffect, useRef } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';
import { SeriesAcquisition } from '@/api/schemas';
import { useIsOnline } from '@/state/connectivityStore';
import { useAppActive } from '@/lib/useAppActive';

const FAST_MS = 3_000;
const IDLE_MS = 30_000;
const ERROR_MS = 60_000;

/** Something is moving: a unit is in flight or a search/import/hydrate job runs. */
export function isAcquiring(data: SeriesAcquisition | undefined): boolean {
  if (!data) return false;
  return (
    data.counts.inFlight > 0 || data.jobs.searching || data.jobs.importing || data.jobs.hydrating
  );
}

/**
 * Polling cadence: 3 s while anything is in flight, 30 s otherwise, stop for
 * good on a 404 (an older server without the route), 60 s while another error
 * persists. No poll cap.
 */
export function acquisitionInterval(
  data: SeriesAcquisition | undefined,
  status: string,
  error: unknown,
): number | false {
  if (status === 'error') {
    if (error instanceof ApiError && error.status === 404) return false;
    return ERROR_MS;
  }
  return isAcquiring(data) ? FAST_MS : IDLE_MS;
}

/**
 * Live per-unit acquisition state for a series. Runs only while signed in,
 * online, the screen is focused and the app is in the foreground; becoming
 * enabled again refetches immediately (stale data is refetched on re-enable).
 * Callers fall back to the static tiles while `data` is undefined (404 or an
 * older server).
 */
export function useSeriesAcquisition(seriesId: string | number) {
  const { state, signOut } = useAuth();
  const online = useIsOnline();
  const focused = useIsFocused();
  const appActive = useAppActive();
  // Numeric key so it nests under the ['series', <number>] detail query.
  const id = Number(seriesId);
  return useQuery({
    enabled: state.status === 'authenticated' && online && focused && appActive,
    queryKey: ['series', id, 'acquisition'],
    staleTime: 0,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return SeriesAcquisition.parse(await client.get(`/api/series/${id}/acquisition`));
    },
    refetchInterval: (q) => acquisitionInterval(q.state.data, q.state.status, q.state.error),
    refetchIntervalInBackground: false,
    retry: false,
  });
}

/** Key for a unit in the owned sets: volume and chapter ids can collide. */
export const unitKey = (kind: string, id: number): string => `${kind}:${id}`;

/**
 * Invalidate the series detail once when a unit turns owned during polling, so
 * files and read state refresh (plus the chapter list when a chapter turned
 * owned). The baseline is the set of units the detail
 * already shows as owned (`knownOwned`, keys from `unitKey`); without it the
 * first response is the baseline. Each unit triggers at most one invalidation
 * while it stays owned, so polls cannot loop; a unit that leaves `owned` can
 * trigger again.
 */
export function useRefreshWhenNewlyOwned(
  seriesId: string | number,
  acquisition: SeriesAcquisition | undefined,
  knownOwned?: ReadonlySet<string>,
): void {
  const qc = useQueryClient();
  const seen = useRef<Set<string> | null>(null);
  const refreshed = useRef<Set<string>>(new Set());
  const known = useRef(knownOwned);
  known.current = knownOwned;
  useEffect(() => {
    if (!acquisition) return;
    const owned = new Set(
      acquisition.units.filter((u) => u.state === 'owned').map((u) => unitKey(u.kind, u.unitId)),
    );
    const prev = seen.current ?? (known.current ? new Set(known.current) : null);
    seen.current = owned;
    for (const k of [...refreshed.current]) if (!owned.has(k)) refreshed.current.delete(k);
    if (prev === null) return;
    const fresh = [...owned].filter((u) => !prev.has(u) && !refreshed.current.has(u));
    if (fresh.length === 0) return;
    fresh.forEach((u) => refreshed.current.add(u));
    void qc.invalidateQueries({ queryKey: ['series', Number(seriesId)], exact: true });
    // Chapter rows (present, fileId for Read) come from their own query.
    if (fresh.some((u) => u.startsWith('chapter:'))) {
      void qc.invalidateQueries({ queryKey: ['series-chapters', Number(seriesId)] });
    }
  }, [acquisition, qc, seriesId]);
}
