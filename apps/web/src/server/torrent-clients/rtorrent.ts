import { realpath, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  mapRtorrentStatus,
  rtorrentAdd,
  rtorrentErase,
  rtorrentFiles,
  rtorrentList,
  rtorrentStart,
  rtorrentStop,
  rtorrentTestConnection,
  type RtorrentTorrent,
} from '@/server/integrations/rtorrent';
import type { TorrentClientSettings } from '@/server/db/settings/torrent-client';
import { logger } from '@/server/logger';
import { mapClientPath } from './path-mapping';
import {
  TorrentClientError,
  wrapClientErrors,
  type TorrentClient,
  type TorrentInfo,
} from './types';

function rawState(t: RtorrentTorrent): string {
  const parts = [t.state === 0 ? 'stopped' : t.isActive ? 'started' : 'paused'];
  if (t.complete) parts.push('complete');
  if (t.hashing > 0) parts.push('hashing');
  if (t.message) parts.push(`message:${t.message}`);
  return parts.join(' ');
}

export function rtorrentTorrentToInfo(t: RtorrentTorrent, nowSec: number): TorrentInfo {
  const remaining = Math.max(0, t.sizeBytes - t.completedBytes);
  const status = mapRtorrentStatus(t);
  return {
    hash: t.hash.toLowerCase(),
    name: t.name,
    category: t.label,
    status,
    progress: t.sizeBytes > 0 ? Math.min(1, t.completedBytes / t.sizeBytes) : t.complete ? 1 : 0,
    sizeBytes: t.sizeBytes,
    completedBytes: t.completedBytes,
    downloadSpeed: t.downRate,
    eta: status !== 'completed' && t.downRate > 0 ? Math.round(remaining / t.downRate) : null,
    seeds: null,
    addedAt: t.startedAt,
    // d.directory is the torrent folder for multi-file torrents and the parent
    // folder for single-file ones, and (unlike d.base_path) stays set when the
    // torrent is stopped. File names from files() are relative to it.
    contentRoot: t.directory,
    ratio: t.ratio,
    seedingSeconds: t.finishedAt ? Math.max(0, nowSec - t.finishedAt) : null,
    rawState: rawState(t),
  };
}

const isInside = (child: string, parent: string) =>
  child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

const errCode = (err: unknown) => (err as NodeJS.ErrnoException | undefined)?.code;

/**
 * Deletes a removed torrent's files from disk. Safety rules:
 *  - only paths that resolve (lexically and through symlinks) strictly inside the
 *    mapped contentRoot are touched; anything escaping via `..`/absolute names is skipped;
 *  - files are unlinked one by one (never a recursive delete);
 *  - multi-file: now-empty directories are pruned upward up to and including the
 *    contentRoot, using rmdir (which refuses non-empty directories);
 *  - single-file: only the file itself is removed; its parent folder (shared with
 *    other downloads) is never pruned.
 * Files that exist but cannot be deleted do not stop the others; after pruning,
 * a TorrentClientError lists them (the torrent is already erased, so nothing
 * would retry a silent failure).
 */
async function deleteTorrentFiles(
  mappedRoot: string,
  files: { path: string }[],
  isMultiFile: boolean,
  hash: string,
): Promise<void> {
  const log = logger().child({ component: 'rtorrent_remove', hash });
  if (!path.isAbsolute(mappedRoot) || path.resolve(mappedRoot) === path.parse(mappedRoot).root) {
    log.warn({ contentRoot: mappedRoot }, 'refusing to delete files: unsafe content root');
    return;
  }
  const root = path.resolve(mappedRoot);
  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch (err) {
    if (errCode(err) === 'ENOENT') {
      log.info({ contentRoot: root }, 'content root already gone');
      return;
    }
    throw err;
  }

  const prune = new Set<string>();
  const failed: { path: string; reason: string }[] = [];
  for (const f of files) {
    const target = path.resolve(root, f.path);
    const lexicallyOk = isMultiFile ? isInside(target, root) : path.dirname(target) === root;
    if (!lexicallyOk || target === root) {
      log.warn({ file: f.path, contentRoot: root }, 'skipping file outside the content root');
      continue;
    }
    let realParent: string;
    try {
      realParent = await realpath(path.dirname(target));
    } catch (err) {
      if (errCode(err) === 'ENOENT') {
        log.info({ file: target }, 'file already missing');
        continue;
      }
      log.warn({ file: target, err: (err as Error).message }, 'could not resolve file folder');
      failed.push({ path: target, reason: (err as Error).message });
      continue;
    }
    const parentOk = isMultiFile
      ? realParent === realRoot || isInside(realParent, realRoot)
      : realParent === realRoot;
    if (!parentOk) {
      log.warn(
        { file: f.path, contentRoot: root },
        'skipping file whose folder resolves outside the content root',
      );
      continue;
    }
    const realTarget = path.join(realParent, path.basename(target));
    try {
      await unlink(realTarget);
    } catch (err) {
      if (errCode(err) === 'ENOENT') {
        log.info({ file: realTarget }, 'file already missing');
      } else {
        log.warn({ file: realTarget, err: (err as Error).message }, 'could not delete file');
        failed.push({ path: realTarget, reason: (err as Error).message });
        continue;
      }
    }
    if (isMultiFile) prune.add(realParent);
  }

  if (isMultiFile) await pruneEmptyDirs(prune, realRoot);

  if (failed.length > 0) {
    throw new TorrentClientError(
      `Could not delete ${failed.length} file(s) of torrent ${hash}: ` +
        failed.map((f) => `${f.path} (${f.reason})`).join('; '),
    );
  }
}

/** rmdir upward from each start dir, stopping at (and including) realRoot. */
async function pruneEmptyDirs(prune: Set<string>, realRoot: string): Promise<void> {
  // Deepest first so siblings are cleared before their parents are tried.
  const starts = [...prune].sort((a, b) => b.length - a.length);
  for (const start of starts) {
    let dir = start;
    while (dir === realRoot || isInside(dir, realRoot)) {
      try {
        await rmdir(dir);
      } catch (err) {
        const code = errCode(err);
        // Not empty (still holds other files) or already removed by another walk.
        if (code !== 'ENOENT') break;
      }
      if (dir === realRoot) break;
      dir = path.dirname(dir);
    }
  }
}

export function createRtorrentClient(
  s: TorrentClientSettings,
  now: () => number = () => Math.floor(Date.now() / 1000),
): TorrentClient {
  const c = s.rtorrent;
  const mapPath = (p: string) => mapClientPath(p, s.pathMappings);
  const list = async () => {
    const nowSec = now();
    return (await rtorrentList(c)).map((t) => ({ raw: t, info: rtorrentTorrentToInfo(t, nowSec) }));
  };

  return {
    kind: 'rtorrent',
    label: 'rTorrent',
    test: () => wrapClientErrors(() => rtorrentTestConnection(c)),
    add: (opts) =>
      wrapClientErrors(() =>
        rtorrentAdd(c, {
          url: opts.url,
          torrentFile: opts.torrentFile,
          label: opts.category,
          directory: s.downloadDir || undefined,
        }),
      ),
    listByCategory: (category) =>
      wrapClientErrors(async () =>
        (await list()).filter((t) => t.raw.label === category).map((t) => t.info),
      ),
    listByHashes: (hashes) =>
      wrapClientErrors(async () => {
        if (hashes.length === 0) return [];
        const wanted = new Set(hashes.map((h) => h.toLowerCase()));
        return (await list()).filter((t) => wanted.has(t.info.hash)).map((t) => t.info);
      }),
    files: (hash) =>
      wrapClientErrors(async () =>
        (await rtorrentFiles(c, hash)).map((f) => ({ name: f.path, size: f.sizeBytes })),
      ),
    pause: (hash) => wrapClientErrors(() => rtorrentStop(c, hash)),
    resume: (hash) => wrapClientErrors(() => rtorrentStart(c, hash)),
    pauseAll: (categories) =>
      wrapClientErrors(async () => {
        const wanted = new Set(categories);
        for (const t of await rtorrentList(c)) {
          if (wanted.has(t.label)) await rtorrentStop(c, t.hash);
        }
      }),
    remove: (hash, opts) =>
      wrapClientErrors(async () => {
        // An unknown info-hash (404) means the torrent is already gone, which is
        // what remove wants (qBittorrent treats an unknown hash the same way).
        const erase = async () => {
          try {
            await rtorrentErase(c, hash);
          } catch (err) {
            if ((err as { status?: unknown }).status !== 404) throw err;
          }
        };
        if (!opts.deleteFiles) {
          await erase();
          return;
        }
        const torrent = (await rtorrentList(c)).find((t) => t.hash === hash.toLowerCase());
        // Already gone from the client (matches qBittorrent, where deleting an
        // unknown hash is a no-op). Without it we can't scope a file delete safely.
        if (!torrent) return;
        const files = await rtorrentFiles(c, hash, { includeDeselected: true });
        await erase();
        await deleteTorrentFiles(
          mapPath(torrent.directory),
          files,
          torrent.isMultiFile,
          torrent.hash,
        );
      }),
    mapPath,
  };
}
