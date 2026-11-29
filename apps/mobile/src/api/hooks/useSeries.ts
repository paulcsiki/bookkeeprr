import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { SeriesDetail } from '@/api/schemas';

/** Poll interval (ms) while the server reports background enrichment running. */
const HYDRATING_POLL_MS = 4_000;

/** One series detail fetch (shared by useSeries and the library's Read button). */
export async function fetchSeriesDetail(
  creds: Parameters<typeof createApiClient>[0],
  onAuthFail: () => void,
  seriesId: number,
): Promise<SeriesDetail> {
  const client = createApiClient(creds, { onAuthFail });
  return SeriesDetail.parse(await client.get(`/api/series/${seriesId}`));
}

/**
 * Imperative series detail fetch through the query cache (same key as
 * useSeries), e.g. for the library's Read button. Rejects when signed out.
 */
export function useFetchSeriesDetail(): (seriesId: number) => Promise<SeriesDetail> {
  const qc = useQueryClient();
  const { state, signOut } = useAuth();
  return (seriesId) => {
    if (state.status !== 'authenticated') return Promise.reject(new Error('unauthenticated'));
    const creds = state.creds;
    return qc.fetchQuery({
      queryKey: ['series', seriesId],
      queryFn: () => fetchSeriesDetail(creds, () => signOut(), seriesId),
      staleTime: 30_000,
    });
  };
}

export function useSeries(seriesId: number | undefined) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated' && typeof seriesId === 'number',
    queryKey: ['series', seriesId],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      return fetchSeriesDetail(state.creds, () => signOut(), seriesId as number);
    },
    // Poll while the server signals background enrichment is running so the UI
    // automatically updates (cover/description/volumes) when the job finishes.
    // The interval is driven by the PREVIOUS response, so the first fetch always
    // runs immediately; subsequent polls happen only while hydrating is true.
    refetchInterval: (query) => {
      const data = query.state.data;
      return data?.hydrating === true ? HYDRATING_POLL_MS : false;
    },
  });
}
