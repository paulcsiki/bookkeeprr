import { z } from 'zod';

/** The mask the server returns instead of a stored password. */
export const TORRENT_SECRET_MASK = '****';

export const TorrentClientKind = z.enum(['qbittorrent', 'rtorrent']);
export type TorrentClientKind = z.infer<typeof TorrentClientKind>;

export const TORRENT_CLIENT_NAME: Record<TorrentClientKind, string> = {
  qbittorrent: 'qBittorrent',
  rtorrent: 'rTorrent',
};

const QbittorrentBlock = z.object({
  host: z.string(),
  port: z.number(),
  username: z.string(),
  password: z.string(),
  useHttps: z.boolean(),
});

const RtorrentBlock = z.object({
  url: z.string(),
  username: z.string(),
  password: z.string(),
});

export const PathMapping = z.object({ remote: z.string(), local: z.string() });
export type PathMapping = z.infer<typeof PathMapping>;

/**
 * `GET /api/settings/torrent-client`: the one active torrent client (or none)
 * plus both connection blocks (passwords masked as `****`), the optional
 * download directory and the remote path mappings.
 */
export const TorrentClientConfig = z.object({
  kind: TorrentClientKind.nullable(),
  qbittorrent: QbittorrentBlock,
  rtorrent: RtorrentBlock,
  downloadDir: z.string(),
  pathMappings: z.array(PathMapping),
  // Imported torrents the active client still holds (removed on a confirmed switch).
  leftoverCount: z.number().int().default(0),
});
export type TorrentClientConfig = z.infer<typeof TorrentClientConfig>;

/** The PUT body: the whole config, plus the confirmation flags of a client switch. */
export type TorrentClientBody = Omit<TorrentClientConfig, 'leftoverCount'> & {
  confirmClearOld?: boolean | undefined;
  deleteOldData?: boolean | undefined;
};

/** `POST /api/torrent-client/test`: 200 `{ ok, version }`, 502 `{ ok: false, error }`. */
export const TorrentTestResult = z.object({
  ok: z.boolean(),
  version: z.string().optional(),
  error: z.string().optional(),
});
export type TorrentTestResult = z.infer<typeof TorrentTestResult>;

/** `POST /api/torrent-client/test-path`. */
export const TorrentPathResult = z.object({ mapped: z.string(), exists: z.boolean() });
export type TorrentPathResult = z.infer<typeof TorrentPathResult>;

/** The 409 body of a refused client switch. */
export const TorrentSwitchConflict = z.object({
  reason: z.enum(['active', 'leftovers']),
  count: z.number().int(),
  message: z.string(),
});
export type TorrentSwitchConflict = z.infer<typeof TorrentSwitchConflict>;
