import { useMutation, useQueryClient } from '@tanstack/react-query';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient, ApiError } from '@/api/client';
import { ManualGrabResponse } from '@/api/schemas';

function serverError(err: ApiError): string | null {
  const body = err.body as { error?: unknown; message?: unknown } | null;
  if (body && typeof body.error === 'string' && body.error) return body.error;
  if (body && typeof body.message === 'string' && body.message) return body.message;
  return null;
}

/**
 * Map the manual-grab error contract to user-readable copy. 400 (invalid
 * magnet or file), 409 (duplicate) and 502 (the torrent client refused or
 * can't see it) pass the server's own wording through; 403 is a permission
 * error; 404 unknown series; 503 no torrent client configured.
 */
export function manualGrabErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return 'Only admins can add downloads.';
    if (err.status === 404) return "That title isn't in the library anymore.";
    if (err.status === 503) return 'No torrent client is configured.';
    if (err.status === 400) return serverError(err) ?? "That magnet link doesn't look valid.";
    if (err.status === 409)
      return serverError(err) ?? 'You already grabbed this torrent for this title.';
    if (err.status === 502)
      return serverError(err) ?? "The torrent client didn't accept the download.";
  }
  return "Couldn't send the download. Check the server.";
}

/** A picked `.torrent` file: a local `file://` (or Android `content://`) uri. */
export type TorrentFile = { uri: string; name: string };

/**
 * Delete the picker's cache copy of an uploaded `.torrent` (a `file://` uri).
 * Best effort: the OS may purge the cache anyway.
 */
function discardCachedTorrent(file: TorrentFile): void {
  if (!file.uri.startsWith('file://')) return;
  let path = file.uri.slice('file://'.length);
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the raw path
  }
  ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
}

/** Largest `.torrent` the server accepts (2 MiB). */
export const MAX_TORRENT_BYTES = 2 * 1024 * 1024;

export type ManualGrabVars =
  { seriesId: number; magnet: string } | { seriesId: number; torrent: TorrentFile };

/**
 * POST a pasted magnet link (JSON) or a `.torrent` file (multipart field
 * `torrent`); the server queues it like any other grab.
 */
export function useManualGrab() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: ManualGrabVars) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      let body: unknown;
      if ('torrent' in vars) {
        const form = new FormData();
        // React Native's FormData takes a { uri, name, type } file part.
        form.append('torrent', {
          uri: vars.torrent.uri,
          name: vars.torrent.name,
          type: 'application/x-bittorrent',
        } as unknown as Blob);
        body = form;
      } else {
        body = { magnet: vars.magnet };
      }
      const raw = await client.post(`/api/series/${vars.seriesId}/manual-grab`, body);
      return ManualGrabResponse.parse(raw);
    },
    onSuccess: (_r, { seriesId }) => {
      // The queued torrent shows up in Activity, the series' unit tiles
      // (['series', id, 'acquisition'] by prefix) and its stored releases.
      void qc.invalidateQueries({ queryKey: ['downloads'] });
      void qc.invalidateQueries({ queryKey: ['series', seriesId] });
      void qc.invalidateQueries({ queryKey: ['series-releases', seriesId] });
    },
    // Each upload picks a fresh copy, so drop this one whatever the outcome.
    onSettled: (_r, _e, vars) => {
      if ('torrent' in vars) discardCachedTorrent(vars.torrent);
    },
  });
}
