export {
  RtorrentError,
  rtorrentTestConnection,
  rtorrentAdd,
  rtorrentList,
  rtorrentFiles,
  rtorrentStop,
  rtorrentStart,
  rtorrentErase,
  mapRtorrentStatus,
  __setRtorrentFetcherForTests,
  __resetRtorrentForTests,
} from './client';
export type { RtorrentConnection, RtorrentTorrent } from './client';
