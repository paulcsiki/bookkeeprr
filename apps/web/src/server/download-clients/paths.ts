import { join } from 'node:path';

/**
 * Root of the downloads area. Suwayomi payloads are staged under
 * `<root>/suwayomi-staging`. (Torrent clients save into the configured
 * download dir, see the torrent client settings.)
 */
export const DOWNLOADS_ROOT = '/media/downloads';

/**
 * Local downloads root for files bookkeeprr writes itself. Overridable with
 * `BOOKKEEPRR_DOWNLOADS_ROOT` (tests point it at a temp dir).
 */
export function downloadsRoot(): string {
  const env = process.env.BOOKKEEPRR_DOWNLOADS_ROOT;
  return env !== undefined && env.length > 0 ? env : DOWNLOADS_ROOT;
}

/**
 * Per-download staging root for a Suwayomi chapter payload. Each payload
 * attempt stages in its own unique subdirectory of it.
 */
export function suwayomiStagingDir(downloadId: number): string {
  return join(downloadsRoot(), 'suwayomi-staging', String(downloadId));
}
