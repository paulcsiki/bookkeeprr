import type { TorrentClient, TorrentInfo } from '@/server/torrent-clients';
import { redactSecrets } from '@/server/util/redact-secrets';

// How the live-stats call to the torrent client went. `client` is the active
// torrent client kind (null when none is configured).
export type ClientStatus = {
  client: string | null;
  state: 'ok' | 'unreachable' | 'not-configured' | 'idle';
  error: string | null;
};

// Best-effort: merge live transfer stats (progress, speed, ETA, seeds) from the
// active torrent client for the active downloads. Never fail the request if the
// client is unconfigured or unreachable - the DB rows are the source of truth.
export async function fetchLiveTorrents(
  client: TorrentClient | null,
  hashes: string[],
): Promise<{ live: Map<string, TorrentInfo>; status: ClientStatus }> {
  if (client === null) {
    return { live: new Map(), status: { client: null, state: 'not-configured', error: null } };
  }
  if (hashes.length === 0) {
    return { live: new Map(), status: { client: client.kind, state: 'idle', error: null } };
  }
  try {
    const torrents = await client.listByHashes(hashes);
    return {
      live: new Map(torrents.map((tt) => [tt.hash.toLowerCase(), tt])),
      status: { client: client.kind, state: 'ok', error: null },
    };
  } catch (err) {
    // Shown to every member on the Activity page: never echo credentials.
    const message = redactSecrets(err instanceof Error ? err.message : 'torrent client error');
    return {
      live: new Map(),
      status: { client: client.kind, state: 'unreachable', error: message },
    };
  }
}
