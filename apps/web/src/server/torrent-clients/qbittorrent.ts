import {
  addTorrent,
  deleteTorrent,
  getAppVersion,
  getTorrentFiles,
  listTorrentsByHashes,
  listTorrentsInCategory,
  pauseTorrent,
  resumeTorrent,
  testConnection,
  type QbtTorrent,
} from '@/server/integrations/qbittorrent';
import type { TorrentClientSettings } from '@/server/db/settings/torrent-client';
import { mapClientPath } from './path-mapping';
import {
  wrapClientErrors,
  type TorrentClient,
  type TorrentInfo,
  type TorrentStatus,
} from './types';

const COMPLETED_STATES = new Set([
  'uploading',
  'pausedUP',
  // qBittorrent 5.x name for pausedUP.
  'stoppedUP',
  'stalledUP',
  'queuedUP',
  'checkingUP',
  'forcedUP',
]);
const FAILED_STATES = new Set(['error', 'missingFiles']);
// A download the user paused: 4.x reports `pausedDL`, 5.x `stoppedDL`.
const PAUSED_DL_STATES = new Set(['pausedDL', 'stoppedDL']);

// Unfinished torrents qBittorrent holds without transferring: queued behind
// the active-download limit, rechecking, allocating or moving files.
const WAITING_DL_STATES = new Set([
  'queuedDL',
  'checkingDL',
  'checkingResumeData',
  'allocating',
  'moving',
]);

/** True when qBittorrent holds an unfinished torrent without transferring by design. */
export function isQbtWaitingState(state: string): boolean {
  return WAITING_DL_STATES.has(state);
}

/** True when qBittorrent reports an unfinished torrent as paused/stopped. */
export function isQbtPausedState(state: string): boolean {
  return PAUSED_DL_STATES.has(state);
}

export function mapQbtState(
  state: string,
  progress: number,
): 'completed' | 'failed' | 'downloading' {
  // Progress wins over state: if the file is fully on disk, treat the
  // download as completed regardless of what the tracker/peer machinery is
  // doing. qBit can report `state: 'error'` for WebSeed-only torrents
  // (tracker returns no peers, all data came from the WebSeed URL) even
  // though `progress === 1` and the bytes are written. Without this check,
  // those downloads get marked `failed` and the importer never runs.
  if (progress >= 1.0) return 'completed';
  if (FAILED_STATES.has(state)) return 'failed';
  if (COMPLETED_STATES.has(state)) return 'completed';
  return 'downloading';
}

// qBittorrent reports 8640000 (100 days) for "infinite" ETA.
const QBT_ETA_INFINITY = 8_640_000;

export function qbtTorrentToInfo(t: QbtTorrent): TorrentInfo {
  const mapped = mapQbtState(t.state, t.progress);
  const status: TorrentStatus =
    mapped === 'downloading' && isQbtPausedState(t.state) ? 'paused' : mapped;
  return {
    hash: t.hash.toLowerCase(),
    name: t.name,
    category: t.category,
    status,
    progress: t.progress,
    sizeBytes: t.size,
    completedBytes: t.completed,
    downloadSpeed: t.dlspeed ?? 0,
    eta: t.eta === undefined || t.eta < 0 || t.eta >= QBT_ETA_INFINITY ? null : t.eta,
    seeds: t.num_seeds ?? null,
    addedAt: t.added_on ?? null,
    contentRoot: t.save_path,
    ratio: t.ratio,
    seedingSeconds: t.seeding_time,
    rawState: t.state,
    ...(mapped === 'downloading' && isQbtWaitingState(t.state) ? { waiting: true } : {}),
  };
}

export function createQbittorrentClient(s: TorrentClientSettings): TorrentClient {
  const c = s.qbittorrent;
  return {
    kind: 'qbittorrent',
    label: 'qBittorrent',
    test: () =>
      wrapClientErrors(async () => {
        await testConnection(c);
        return { version: await getAppVersion(c) };
      }),
    add: (opts) =>
      wrapClientErrors(() =>
        addTorrent(c, {
          url: opts.url,
          torrentFile: opts.torrentFile,
          category: opts.category,
          tags: [],
          savePath: s.downloadDir || undefined,
        }),
      ),
    listByCategory: (category) =>
      wrapClientErrors(async () =>
        (await listTorrentsInCategory(c, category)).map(qbtTorrentToInfo),
      ),
    listByHashes: (hashes) =>
      wrapClientErrors(async () => (await listTorrentsByHashes(c, hashes)).map(qbtTorrentToInfo)),
    files: (hash) =>
      wrapClientErrors(async () =>
        (await getTorrentFiles(c, hash))
          // Deselected (priority 0) files never land on disk.
          .filter((f) => f.priority !== 0)
          .map((f) => ({ name: f.name, size: f.size })),
      ),
    pause: (hash) => wrapClientErrors(() => pauseTorrent(c, hash)),
    resume: (hash) => wrapClientErrors(() => resumeTorrent(c, hash)),
    pauseAll: (categories) =>
      wrapClientErrors(async () => {
        const hashes: string[] = [];
        for (const cat of categories) {
          try {
            for (const t of await listTorrentsInCategory(c, cat)) hashes.push(t.hash);
          } catch {
            // Best-effort (as before): one unreadable category must not block the rest.
          }
        }
        if (hashes.length > 0) await pauseTorrent(c, hashes.join('|'));
      }),
    remove: (hash, opts) =>
      wrapClientErrors(() => deleteTorrent(c, hash, { deleteFiles: opts.deleteFiles })),
    mapPath: (p) => mapClientPath(p, s.pathMappings),
  };
}
