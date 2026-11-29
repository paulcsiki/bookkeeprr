import {
  isTorrentClientConfigured,
  torrentClientSetting,
  type TorrentClientSettings,
} from '@/server/db/settings/torrent-client';
import { createQbittorrentClient } from './qbittorrent';
import { createRtorrentClient } from './rtorrent';
import type { TorrentClient, TorrentClientKind } from './types';

export * from './types';
export { mapClientPath, type PathMapping } from './path-mapping';

let override: TorrentClient | null | undefined;

/** Test hook: force `getTorrentClient()` to return `c`; `null` forces "none". */
export function __setTorrentClientForTests(c: TorrentClient | null): void {
  override = c;
}
/** Test hook: drop the override so `getTorrentClient()` reads settings again. */
export function __resetTorrentClientForTests(): void {
  override = undefined;
}

/** Builds a client for `kind` from (possibly unsaved) settings. */
export function createTorrentClient(
  s: TorrentClientSettings,
  kind: TorrentClientKind,
): TorrentClient {
  return kind === 'rtorrent' ? createRtorrentClient(s) : createQbittorrentClient(s);
}

/** The active, configured torrent client, or null when none is set up. */
export async function getTorrentClient(): Promise<TorrentClient | null> {
  if (override !== undefined) return override;
  const s = await torrentClientSetting.get();
  if (s.kind === null || !isTorrentClientConfigured(s)) return null;
  return createTorrentClient(s, s.kind);
}
