import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';

export type ReplayWindow = 30 | 90 | 180 | null;

/**
 * Start a replay of past releases (`POST /api/settings/matcher/replays`): a
 * window in days, or `{ windowDays, seriesId }` to replay one series.
 */
export function useRunReplay() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (arg: ReplayWindow | { windowDays: ReplayWindow; seriesId: number }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const body = arg !== null && typeof arg === 'object' ? arg : { windowDays: arg };
      try {
        const res = z
          .object({ runId: z.number() })
          .parse(await client.post('/api/settings/matcher/replays', body));
        return { runId: res.runId, alreadyRunning: false as const };
      } catch (e) {
        // One replay at a time: the server names the one in progress.
        if (e instanceof ApiError && e.status === 409) {
          const body = e.body as { runId?: unknown } | null;
          return {
            runId: typeof body?.runId === 'number' ? body.runId : null,
            alreadyRunning: true as const,
          };
        }
        throw e;
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['matcher-replays'] }),
  });
}

/** "Replay after saving" (`PATCH /api/settings/matcher/auto-replay`). */
export function useSetAutoReplay() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      await client.patch('/api/settings/matcher/auto-replay', { enabled });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['matcher'] }),
  });
}

const AdoptResponse = z.object({
  adopted: z.number(),
  failed: z.array(z.object({ replayId: z.number(), error: z.string() })),
});
export type AdoptResult = z.infer<typeof AdoptResponse>;

/** Grab the flipped decisions of a replay run (`POST .../replays/:runId/adopt`). */
export function useAdoptReplay(runId: number) {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (replayIds: number[]) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return AdoptResponse.parse(
        await client.post(`/api/settings/matcher/replays/${runId}/adopt`, { replayIds }),
      );
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['matcher-replay', runId] });
      void qc.invalidateQueries({ queryKey: ['matcher-replays'] });
      void qc.invalidateQueries({ queryKey: ['downloads'] });
    },
  });
}
