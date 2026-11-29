import type { TorrentClientSettings } from '@/server/db/settings/torrent-client';

export const SECRET_MASK = '****';

type Qbt = TorrentClientSettings['qbittorrent'];
type Rt = TorrentClientSettings['rtorrent'];

/** Same full endpoint: host AND port AND scheme. */
export function sameQbtEndpoint(a: Qbt, b: Qbt): boolean {
  return a.host === b.host && a.port === b.port && a.useHttps === b.useHttps;
}

export function sameRtorrentEndpoint(a: Rt, b: Rt): boolean {
  return a.url === b.url;
}

/**
 * A blank or masked password reuses the stored secret only when the endpoint
 * is unchanged. `undefined` means the secret may not be reused for this endpoint.
 */
export function resolveSecret(
  submitted: string | undefined,
  stored: string,
  endpointUnchanged: boolean,
): { password: string } | { reuseRefused: true } {
  const s = submitted ?? '';
  if (s !== '' && s !== SECRET_MASK) return { password: s };
  if (endpointUnchanged) return { password: stored };
  return stored === '' ? { password: '' } : { reuseRefused: true };
}
