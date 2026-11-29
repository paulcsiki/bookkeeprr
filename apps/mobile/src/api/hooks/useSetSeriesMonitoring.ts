import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import type { SeriesSummary } from '@/api/schemas';

export type MonitoringMode = 'all' | 'future' | 'missing' | 'none';
type MonitorTarget = Pick<SeriesSummary, 'id' | 'contentType'> & {
  status?: string | null | undefined;
  totalVolumes?: number | null | undefined;
  /** Already monitored: "Monitor" leaves it on its current mode. */
  monitored?: boolean | undefined;
};

/**
 * The mode "Monitor" turns on for a series. Single books (ebook, audiobook)
 * only have All / None (the server stores `future` as `none` for them), and a
 * finished or cancelled series never gets new releases, so both get `all`.
 * The server also switches `future` off for a series with at most one volume
 * unless it is a releasing manga, comic or novel (a newly started series:
 * `shouldAutoDisableFutureMonitoring`), so those get `all` too. Everything
 * else gets `future`, the same rule as web quick add.
 */
export function monitorOnMode(s: MonitorTarget): 'all' | 'future' {
  if (s.contentType === 'ebook' || s.contentType === 'audio') return 'all';
  if (s.status === 'finished' || s.status === 'cancelled') return 'all';
  // Only manga, comics and novels reach here, so every series is a serial.
  if (s.totalVolumes != null && s.totalVolumes <= 1 && s.status !== 'releasing') return 'all';
  return 'future';
}

/**
 * Turn monitoring on or off for one or more series (library long-press /
 * Android selection). On = `monitorOnMode`, off = `none`. Turning monitoring
 * on never touches a series that is already monitored, so a bulk Monitor can't
 * lower an "All" series to "Future only"; those resolve to `null`. Resolves to
 * the `monitoring` each PATCH response reports (in order), so callers can tell
 * the user what the server actually stored. Series are patched one by one;
 * the library is refreshed whether all, some or none of them changed, so a
 * failure part-way never leaves the already-changed series showing their old
 * state.
 */
export function useSetSeriesMonitoring() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      series,
      monitored,
    }: {
      series: MonitorTarget[];
      monitored: boolean;
    }): Promise<(MonitoringMode | null)[]> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const stored: (MonitoringMode | null)[] = [];
      for (const s of series) {
        if (monitored && s.monitored === true) {
          stored.push(null);
          continue;
        }
        const res = await client.patch<{ monitoring?: MonitoringMode }>(`/api/series/${s.id}`, {
          monitoring: monitored ? monitorOnMode(s) : 'none',
        });
        stored.push(res?.monitoring ?? null);
      }
      return stored;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['library'] });
      qc.invalidateQueries({ queryKey: ['library-summary'] });
      qc.invalidateQueries({ queryKey: ['series'] });
      // The calendar ("Will grab") and Home widgets follow monitoring too.
      qc.invalidateQueries({ queryKey: ['calendar'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/** True when a "Monitor" request left at least one series unmonitored on the server. */
export function monitorDidNotStick(stored: (MonitoringMode | null)[]): boolean {
  return stored.some((m) => m === 'none');
}
