/** Display names of the supported torrent clients (client- and server-safe). */
export const TORRENT_CLIENT_LABEL = {
  qbittorrent: 'qBittorrent',
  rtorrent: 'rTorrent',
} as const;

export type TorrentClientName = keyof typeof TORRENT_CLIENT_LABEL;
