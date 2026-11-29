import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { ReplayRunsResponse, ReplayRunDetailResponse } from '@/api/schemas';
import { useAppActive } from '@/lib/useAppActive';
import { useScreenFocused } from '@/lib/useScreenFocused';

/** How often a replay screen refetches while a run is still running (web: 5 s). */
export const REPLAY_POLL_MS = 5_000;

/** Poll interval for the runs list: while a run is running and the screen is live. */
export function replaysPollMs(data: ReplayRunsResponse | undefined, live: boolean): number | false {
  return live && data?.runs.some((r) => r.status === 'running') ? REPLAY_POLL_MS : false;
}

/** Poll interval for one run's detail: while it is running and the screen is live. */
export function replayRunPollMs(
  data: ReplayRunDetailResponse | undefined,
  live: boolean,
): number | false {
  return live && data?.run.status === 'running' ? REPLAY_POLL_MS : false;
}

// Recent matcher replay runs (newest first).
// GET /api/settings/matcher/replays?limit=N → { runs }.
// Polls while any listed run is running, only while the screen is focused and
// the app is in the foreground.
export function useMatcherReplays(limit = 20) {
  const { state, signOut } = useAuth();
  const focused = useScreenFocused();
  const appActive = useAppActive();
  const live = focused && appActive;
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['matcher-replays', limit],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return ReplayRunsResponse.parse(
        await client.get(`/api/settings/matcher/replays?limit=${limit}`),
      );
    },
    refetchInterval: (q) => replaysPollMs(q.state.data, live),
    refetchIntervalInBackground: false,
  });
}

// One replay run + its per-release outcome rows (all kinds, first page).
// GET /api/settings/matcher/replays/:runId?page=0&pageSize=200 → { run, rows, total }.
// 200 is the server's pageSize ceiling — plenty for the mobile detail sheet.
export function useMatcherReplayDetail(runId: number | null) {
  const { state, signOut } = useAuth();
  const focused = useScreenFocused();
  const appActive = useAppActive();
  const live = focused && appActive;
  return useQuery({
    enabled: state.status === 'authenticated' && runId !== null,
    queryKey: ['matcher-replay', runId],
    queryFn: async () => {
      if (state.status !== 'authenticated' || runId === null) {
        throw new Error('unauthenticated');
      }
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return ReplayRunDetailResponse.parse(
        await client.get(`/api/settings/matcher/replays/${runId}?page=0&pageSize=200`),
      );
    },
    refetchInterval: (q) => replayRunPollMs(q.state.data, live),
    refetchIntervalInBackground: false,
  });
}
