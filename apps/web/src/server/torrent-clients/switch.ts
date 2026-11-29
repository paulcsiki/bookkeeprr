import {
  countActiveDownloadsByClient,
  listLeftoverDownloadsByClient,
  markDownloadsDetached,
} from '@/server/db/downloads';
import {
  torrentClientSetting,
  type TorrentClientSettings,
} from '@/server/db/settings/torrent-client';
import type { DownloadRow } from '@/server/db/schema';
import { resolveSecret, sameQbtEndpoint, sameRtorrentEndpoint } from './secrets';
import { createTorrentClient, type TorrentClientKind } from '@/server/torrent-clients';

export type SwitchOutcome =
  | { ok: true; cleared: number; clearErrors: string[] }
  | { ok: false; reason: 'active'; count: number }
  | { ok: false; reason: 'leftovers'; count: number };

/** Cap on asking the old client which leftovers it still holds (best-effort). */
const LEFTOVER_PROBE_TIMEOUT_MS = 5_000;
/** Hashes per listByHashes call (qBittorrent takes them in the query string). */
const LEFTOVER_PROBE_CHUNK = 100;

type LeftoverScan = {
  /** Imported, still-attached rows of the client; all are detached on a switch. */
  rows: DownloadRow[];
  /** The rows whose torrent the client still holds; null when it could not be asked. */
  held: DownloadRow[] | null;
  /** Why the client could not be asked. */
  error?: string;
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Most imported torrents were already removed by the cleanup policy, so the
 * DB rows over-count: ask the client which of them it still holds.
 */
async function scanLeftovers(
  settings: TorrentClientSettings,
  kind: TorrentClientKind,
): Promise<LeftoverScan> {
  const rows = await listLeftoverDownloadsByClient(kind);
  if (rows.length === 0) return { rows, held: [] };
  try {
    const client = createTorrentClient(settings, kind);
    const refs = rows.map((r) => r.clientRef);
    const present = new Set<string>();
    await withTimeout(
      (async () => {
        for (let i = 0; i < refs.length; i += LEFTOVER_PROBE_CHUNK) {
          const live = await client.listByHashes(refs.slice(i, i + LEFTOVER_PROBE_CHUNK));
          for (const t of live) present.add(t.hash.toLowerCase());
        }
      })(),
      LEFTOVER_PROBE_TIMEOUT_MS,
    );
    return { rows, held: rows.filter((r) => present.has(r.clientRef.toLowerCase())) };
  } catch (err) {
    return { rows, held: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Imported torrents `kind` still holds: the rows (status 'imported', detachedAt
 * null) whose torrent the client still lists, or all such rows when the client
 * can't be reached.
 */
export async function countLeftovers(
  kind: TorrentClientKind,
  settings?: TorrentClientSettings,
): Promise<number> {
  const scan = await scanLeftovers(settings ?? (await torrentClientSetting.get()), kind);
  return (scan.held ?? scan.rows).length;
}

/** Blank/masked passwords keep the stored secret only while that block's endpoint is unchanged; otherwise they clear. */
function keepSecret(next: string, stored: string, endpointUnchanged: boolean): string {
  const r = resolveSecret(next, stored, endpointUnchanged);
  return 'password' in r ? r.password : '';
}

function mergeSecrets(
  next: TorrentClientSettings,
  current: TorrentClientSettings,
): TorrentClientSettings {
  return {
    ...next,
    qbittorrent: {
      ...next.qbittorrent,
      password: keepSecret(
        next.qbittorrent.password,
        current.qbittorrent.password,
        sameQbtEndpoint(next.qbittorrent, current.qbittorrent),
      ),
    },
    rtorrent: {
      ...next.rtorrent,
      password: keepSecret(
        next.rtorrent.password,
        current.rtorrent.password,
        sameRtorrentEndpoint(next.rtorrent, current.rtorrent),
      ),
    },
  };
}

/**
 * Saves torrent client settings. Changing the active client is refused while
 * the old client has active downloads, and needs `confirmClearOld` when it
 * still holds imported torrents; those are then removed from the old client
 * (best-effort) before the switch. Every imported row of the old client is
 * detached, including ones whose torrent was already gone. When the old client
 * can't be reached, the DB count stands in for the 409, and a confirmed switch
 * records one error and detaches the rows without trying each removal.
 */
export async function saveTorrentClientSettings(
  next: TorrentClientSettings,
  opts: { confirmClearOld?: boolean; deleteOldData?: boolean },
): Promise<SwitchOutcome> {
  const current = await torrentClientSetting.get();
  const merged = mergeSecrets(next, current);
  const oldKind = current.kind;

  if (merged.kind === oldKind || oldKind === null) {
    await torrentClientSetting.set(merged);
    return { ok: true, cleared: 0, clearErrors: [] };
  }

  const active = await countActiveDownloadsByClient(oldKind);
  if (active > 0) return { ok: false, reason: 'active', count: active };

  const scan = await scanLeftovers(current, oldKind);
  const toClear = scan.held ?? scan.rows;
  if (toClear.length > 0 && !opts.confirmClearOld) {
    return { ok: false, reason: 'leftovers', count: toClear.length };
  }

  const clearErrors: string[] = [];
  if (scan.held === null) {
    clearErrors.push(`Could not reach the old client to remove its torrents: ${scan.error}`);
  } else if (scan.held.length > 0) {
    const client = createTorrentClient(current, oldKind);
    for (const row of scan.held) {
      try {
        await client.remove(row.clientRef, { deleteFiles: !!opts.deleteOldData });
      } catch (err) {
        clearErrors.push(`${row.clientRef}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  await markDownloadsDetached(scan.rows.map((r) => r.id));

  await torrentClientSetting.set(merged);
  return { ok: true, cleared: scan.held?.length ?? 0, clearErrors };
}
