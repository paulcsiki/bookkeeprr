import type { TorrentClientKind } from '@/server/db/settings/torrent-client';

export type { TorrentClientKind };

export type TorrentStatus = 'downloading' | 'paused' | 'completed' | 'failed';

export type TorrentInfo = {
  hash: string;
  name: string;
  category: string;
  status: TorrentStatus;
  progress: number;
  sizeBytes: number;
  completedBytes: number;
  downloadSpeed: number;
  eta: number | null;
  seeds: number | null;
  addedAt: number | null;
  /** Client-side path, before path mapping. File names from `files()` are relative to it. */
  contentRoot: string;
  ratio: number;
  seedingSeconds: number | null;
  rawState: string;
  /**
   * The client holds the torrent without transferring by design: queued behind
   * its active-download limit, rechecking, allocating or moving files. Not a
   * stall, so the watcher restarts the stall clock while this is set.
   */
  waiting?: boolean;
};

export class TorrentClientError extends Error {
  constructor(
    message: string,
    public status?: number,
    public override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'TorrentClientError';
  }
}

export interface TorrentClient {
  kind: TorrentClientKind;
  /** Display name: 'qBittorrent' | 'rTorrent'. */
  label: string;
  test(): Promise<{ version: string }>;
  /** Adds into the category/label; uses settings.downloadDir when non-empty. */
  add(opts: { url?: string; torrentFile?: Buffer; category: string }): Promise<void>;
  listByCategory(category: string): Promise<TorrentInfo[]>;
  listByHashes(hashes: string[]): Promise<TorrentInfo[]>;
  /** File names are relative to the torrent's `contentRoot`. */
  files(hash: string): Promise<{ name: string; size: number }[]>;
  pause(hash: string): Promise<void>;
  resume(hash: string): Promise<void>;
  pauseAll(categories: string[]): Promise<void>;
  remove(hash: string, opts: { deleteFiles: boolean }): Promise<void>;
  /** Rewrites a client-side path to the local view using the stored path mappings. */
  mapPath(clientPath: string): string;
}

/** Runs `fn`, rethrowing provider errors as TorrentClientError (status + cause kept). */
export async function wrapClientErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof TorrentClientError) throw err;
    if (err instanceof Error) {
      const status = (err as { status?: unknown }).status;
      throw new TorrentClientError(
        err.message,
        typeof status === 'number' ? status : undefined,
        err,
      );
    }
    throw new TorrentClientError(String(err), undefined, err);
  }
}
