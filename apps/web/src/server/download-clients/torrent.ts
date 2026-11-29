import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { getRelease } from '@/server/db/releases';
import { getSeries } from '@/server/db/series';
import type { DownloadRow } from '@/server/db/schema';
import { getQbtCategory } from '@/server/content-type/paths';
import {
  getTorrentClient,
  TorrentClientError,
  type TorrentClient,
  type TorrentClientKind,
  type TorrentInfo,
} from '@/server/torrent-clients';
import type { DownloadClient, ClientStatus, Payload } from './types';

async function requireClient(kind: TorrentClientKind): Promise<TorrentClient> {
  const c = await getTorrentClient();
  if (!c) throw new Error('importer: no torrent client configured');
  if (c.kind !== kind) throw new Error(`importer: ${kind} is not the active torrent client`);
  return c;
}

async function categoryFor(download: DownloadRow): Promise<string | null> {
  const release = await getRelease(download.releaseId);
  if (!release || release.seriesId === null) return null;
  const series = await getSeries(release.seriesId);
  return series ? getQbtCategory(series.contentType) : null;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** The `files-not-ready:` prefix is what the import job and tests key off. */
function notReady(client: TorrentClient, clientPath: string, mappedPath: string): string {
  return `files-not-ready: ${client.label} reports ${clientPath} but ${mappedPath} doesn't exist - check path mappings`;
}

/** Persisted failure-error prefix; qBittorrent keeps its historical `qbt-state:`. */
function stateErrorPrefix(kind: TorrentClientKind): string {
  return kind === 'qbittorrent' ? 'qbt-state' : `${kind}-state`;
}

function toClientStatus(kind: TorrentClientKind, ref: string, t: TorrentInfo): ClientStatus {
  const status: ClientStatus['status'] =
    t.status === 'completed' || t.status === 'failed' ? t.status : 'downloading';
  return {
    ref,
    status,
    // Torrents track progress as bytes; `progress` is informational only.
    bytesDownloaded: t.completedBytes,
    progress: t.progress,
    speed: t.downloadSpeed,
    rawState: t.rawState,
    ...(t.status === 'paused' ? { paused: true } : {}),
    ...(status === 'downloading' && t.waiting ? { waiting: true } : {}),
    ...(status === 'failed' ? { error: `${stateErrorPrefix(kind)}:${t.rawState}` } : {}),
  };
}

/**
 * A DownloadClient backed by the active TorrentClient. Registered once per
 * torrent kind; only the instance whose kind matches the active client is
 * configured, so rows of the inactive kind are left alone by the watcher.
 */
export function torrentDownloadClient(kind: TorrentClientKind): DownloadClient {
  return {
    kind,

    async isConfigured() {
      const c = await getTorrentClient();
      return c !== null && c.kind === kind;
    },

    async poll(downloads) {
      const client = await requireClient(kind);
      const cats: string[] = [];
      for (const d of downloads) {
        const cat = await categoryFor(d);
        if (cat !== null && !cats.includes(cat)) cats.push(cat);
      }
      // No resolvable category (every download orphaned): nothing to list, and
      // no status is reported so the rows are left untouched.
      if (cats.length === 0) return [];
      const byHash = new Map<string, TorrentInfo>();
      for (const cat of cats) {
        for (const t of await client.listByCategory(cat)) byHash.set(t.hash.toLowerCase(), t);
      }
      return downloads.map((d): ClientStatus => {
        const t = byHash.get(d.clientRef.toLowerCase());
        if (!t) return { ref: d.clientRef, status: 'missing' };
        return toClientStatus(kind, d.clientRef, t);
      });
    },

    async remove(ref, opts) {
      const client = await requireClient(kind);
      await client.remove(ref, { deleteFiles: opts?.deleteFiles ?? false });
    },

    async fetchPayload(download): Promise<Payload> {
      const client = await requireClient(kind);
      // List by the series' resolved category (NOT a hardcoded one) so
      // non-manga / custom-category torrents are found.
      const category = await categoryFor(download);
      if (category === null) throw new Error('importer: release orphaned (no series)');
      const ref = download.clientRef.toLowerCase();
      const torrent = (await client.listByCategory(category)).find(
        (t) => t.hash.toLowerCase() === ref,
      );
      if (!torrent) {
        return {
          kind: 'gone',
          reason: `importer: torrent ${download.clientRef} not found in ${client.label}`,
        };
      }
      let files: { name: string; size: number }[];
      try {
        files = await client.files(download.clientRef);
      } catch (err) {
        const e = err as Error;
        const isNotFound =
          e instanceof TorrentClientError &&
          (e.status === 404 || /not.?found|404/i.test(e.message));
        if (isNotFound) return { kind: 'gone', reason: e.message };
        throw err;
      }
      const clientRoot = torrent.contentRoot;
      const rootDir = client.mapPath(clientRoot);
      // The client may report a path this container can't see yet (e.g. a
      // move-on-complete still running, or a missing path mapping).
      if (!(await exists(rootDir))) {
        return { kind: 'not-ready', reason: notReady(client, clientRoot, rootDir) };
      }
      for (const f of files) {
        if (!(await exists(join(rootDir, f.name)))) {
          return {
            kind: 'not-ready',
            reason: notReady(client, join(clientRoot, f.name), join(rootDir, f.name)),
          };
        }
      }
      return {
        kind: 'ready',
        rootDir,
        files: files.map((f) => ({ name: f.name, size: f.size })),
      };
    },
  };
}
