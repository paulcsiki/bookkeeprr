import { useQuery, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { DownloadsResponse } from '@/api/schemas';
import { useAppActive } from '@/lib/useAppActive';
import { useScreenFocused } from '@/lib/useScreenFocused';

/** Query key for the downloads list; `seriesId` narrows it to one series. */
export const downloadsKey = (seriesId?: string | undefined) => ['downloads', { seriesId }] as const;

/**
 * The downloads list. Loads wherever it's used, but polls only while its
 * screen is focused and the app is in the foreground: Library stays mounted
 * under every tab and must not poll from behind them.
 */
export function useDownloads(seriesId?: string | undefined) {
  const { state, signOut } = useAuth();
  const focused = useScreenFocused();
  const appActive = useAppActive();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: downloadsKey(seriesId),
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.get(
        seriesId ? `/api/downloads?seriesId=${encodeURIComponent(seriesId)}` : '/api/downloads',
      );
      return DownloadsResponse.parse(raw);
    },
    refetchInterval: focused && appActive ? 5_000 : false,
    refetchIntervalInBackground: false,
  });
}

export type DownloadListSnapshot = [QueryKey, DownloadsResponse];

/** True for the list queries (`['downloads', { seriesId }]`), never counts/active. */
const isListKey = (key: QueryKey) => typeof key[1] === 'object' && key[1] !== null;

/**
 * Optimistically edit every cached downloads list, filtered or not, and return
 * a snapshot of each touched query for `restoreDownloadLists`.
 */
export async function patchDownloadLists(
  qc: QueryClient,
  edit: (rows: DownloadsResponse['downloads']) => DownloadsResponse['downloads'],
): Promise<DownloadListSnapshot[]> {
  await qc.cancelQueries({
    queryKey: ['downloads'],
    predicate: (q) => isListKey(q.queryKey),
  });
  const snaps: DownloadListSnapshot[] = [];
  for (const [key, data] of qc.getQueriesData<DownloadsResponse>({
    queryKey: ['downloads'],
    predicate: (q) => isListKey(q.queryKey),
  })) {
    if (!data || !Array.isArray(data.downloads)) continue;
    snaps.push([key, data]);
    qc.setQueryData<DownloadsResponse>(key, { ...data, downloads: edit(data.downloads) });
  }
  return snaps;
}

export function restoreDownloadLists(qc: QueryClient, snaps: DownloadListSnapshot[] | undefined) {
  for (const [key, data] of snaps ?? []) qc.setQueryData(key, data);
}
