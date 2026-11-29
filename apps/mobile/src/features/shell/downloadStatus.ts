import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { DownloadsResponse } from '@/api/schemas';
import { useIsOnline } from '@/state/connectivityStore';
import { useAppActive } from '@/lib/useAppActive';

/**
 * What the sidebar footer's download-status card shows:
 *   active  N downloading, aggregate speed, the first title and its progress
 *   idle    the client is connected and the queue is empty
 *   down    a client is configured but unreachable
 *   none    no download client configured
 */
export type DlState = 'active' | 'idle' | 'down' | 'none';

export interface ShellDownloadStatus {
  state: DlState;
  /** Downloading or queued torrents. */
  count: number;
  /** Aggregate bytes per second. */
  speed: number;
  title: string | null;
  /** 0..1 of the first active download, null when unknown. */
  progress: number | null;
  /** 'qBittorrent' / 'rTorrent' / null. */
  clientName: string | null;
}

const CLIENT_NAMES: Record<string, string> = { qbittorrent: 'qBittorrent', rtorrent: 'rTorrent' };

/** Pure summary of GET /api/downloads for the footer card. */
export function summarizeDownloads(resp: DownloadsResponse): ShellDownloadStatus {
  const active = resp.downloads.filter((d) => d.status === 'downloading' || d.status === 'queued');
  const torrent = resp.clients?.torrent;
  const clientName = torrent?.client ? (CLIENT_NAMES[torrent.client] ?? torrent.client) : null;
  const first = active.find((d) => d.status === 'downloading') ?? active[0];
  const speed = active.reduce((n, d) => n + (d.downloadSpeed ?? 0), 0);
  const base = {
    count: active.length,
    speed,
    title: first ? (first.series?.title ?? first.release?.title ?? null) : null,
    progress: first?.progress ?? null,
    clientName,
  };
  if (active.length > 0) return { state: 'active', ...base };
  if (torrent?.state === 'not-configured') return { state: 'none', ...base };
  if (torrent?.state === 'unreachable') return { state: 'down', ...base };
  return { state: 'idle', ...base };
}

const IDLE: ShellDownloadStatus = {
  state: 'idle',
  count: 0,
  speed: 0,
  title: null,
  progress: null,
  clientName: null,
};

/** Polls the queue (10 s) while online and in the foreground. */
export function useShellDownloadStatus(): ShellDownloadStatus {
  const { state, signOut } = useAuth();
  const online = useIsOnline();
  const appActive = useAppActive();
  const q = useQuery({
    enabled: state.status === 'authenticated' && online && appActive,
    queryKey: ['downloads', 'shell-status'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return summarizeDownloads(DownloadsResponse.parse(await client.get('/api/downloads')));
    },
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  return q.data ?? IDLE;
}
