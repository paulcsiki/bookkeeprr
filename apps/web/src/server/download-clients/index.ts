import type { DownloadClientKind } from '@/server/db/downloads';
import type { DownloadClient } from './types';
import { torrentDownloadClient } from './torrent';
import { suwayomiClient } from './suwayomi';

export type { DownloadClient, ClientStatus, Payload, PayloadFile } from './types';

const builtins: Partial<Record<DownloadClientKind, DownloadClient>> = {
  qbittorrent: torrentDownloadClient('qbittorrent'),
  rtorrent: torrentDownloadClient('rtorrent'),
  suwayomi: suwayomiClient,
};
const clients: Partial<Record<DownloadClientKind, DownloadClient>> = { ...builtins };

export function getDownloadClient(kind: DownloadClientKind): DownloadClient {
  const c = clients[kind];
  if (!c) throw new Error(`download client ${kind} not available`);
  return c;
}

/** Test-only: override a client kind, or pass `null` to restore the built-in. */
export function __setDownloadClientForTests(
  kind: DownloadClientKind,
  client: DownloadClient | null,
): void {
  const builtin = builtins[kind];
  if (client) clients[kind] = client;
  else if (builtin) clients[kind] = builtin;
  else delete clients[kind];
}
