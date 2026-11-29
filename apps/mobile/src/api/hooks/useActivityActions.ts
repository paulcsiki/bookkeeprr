import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { useAuth } from '@/auth/AuthContext';
import { isLiveSession } from '@/auth/live-session';
import { ApiError, createApiClient } from '@/api/client';
import { toast } from '@/state/toastStore';
import type { Download } from '@/api/schemas';
import { deleteDownloadPath } from './useDeleteDownload';
import {
  patchDownloadLists,
  restoreDownloadLists,
  type DownloadListSnapshot,
} from './useDownloads';

/** The ref every download-control route takes (`clientRef`, else the legacy alias). */
export const downloadRef = (d: Pick<Download, 'qbtHash' | 'clientRef'>): string =>
  d.clientRef ?? d.qbtHash;

/** Re-read everything the Activity screen and the Home header button show. */
export function refreshActivity(qc: QueryClient): void {
  // Prefix match: covers ['downloads'], ['downloads', 'counts'] (Home button)
  // and ['downloads', 'active'].
  void qc.invalidateQueries({ queryKey: ['downloads'] });
}

function useClient() {
  const { state, signOut } = useAuth();
  return () => {
    if (state.status !== 'authenticated') throw new Error('unauthenticated');
    return createApiClient(state.creds, { onAuthFail: () => signOut() });
  };
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return "You don't have permission to do that";
    const body = err.body as { message?: unknown; error?: unknown } | null;
    if (body && typeof body.message === 'string') return body.message;
  }
  return fallback;
}

/**
 * Pause or resume one torrent download (`POST /api/downloads/:ref/pause|resume`).
 * The `paused` flag flips optimistically so the button answers at once.
 */
export function usePauseDownload() {
  const qc = useQueryClient();
  const client = useClient();
  return useMutation<
    void,
    unknown,
    { download: Download; pause: boolean; title: string },
    { prev?: DownloadListSnapshot[] | undefined }
  >({
    mutationFn: async ({ download, pause }) => {
      await client().post(
        `/api/downloads/${encodeURIComponent(downloadRef(download))}/${pause ? 'pause' : 'resume'}`,
        {},
      );
    },
    onMutate: async ({ download, pause }) => {
      const prev = await patchDownloadLists(qc, (rows) =>
        rows.map((d) =>
          d.id === download.id
            ? { ...d, paused: pause, downloadSpeed: pause ? 0 : d.downloadSpeed }
            : d,
        ),
      );
      return { prev };
    },
    onSuccess: (_r, { pause, title }) => {
      toast({ message: `${pause ? 'Paused' : 'Resumed'} ${title}`, tone: 'ok' });
    },
    onError: (err, _v, ctx) => {
      restoreDownloadLists(qc, ctx?.prev);
      if (err instanceof ApiError && err.status === 409) {
        toast({ message: "Suwayomi chapters can't be paused", tone: 'info' });
      } else {
        toast({ message: errorMessage(err, "Couldn't reach the download client"), tone: 'err' });
      }
    },
    onSettled: () => refreshActivity(qc),
  });
}

/** Pause every bookkeeprr torrent in the torrent client (`POST /api/downloads/pause-all`). */
export function usePauseAll() {
  const qc = useQueryClient();
  const client = useClient();
  return useMutation<void, unknown, { hasSuwayomi: boolean }>({
    mutationFn: async () => {
      await client().post('/api/downloads/pause-all', {});
    },
    onSuccess: (_r, { hasSuwayomi }) => {
      toast({
        message: 'Paused all downloads',
        sub: hasSuwayomi ? 'Suwayomi chapters keep going; they cannot be paused.' : undefined,
        tone: 'ok',
      });
    },
    onError: (err) =>
      toast({ message: errorMessage(err, "Couldn't reach the download client"), tone: 'err' }),
    onSettled: () => refreshActivity(qc),
  });
}

/** Clear the download history (`DELETE /api/downloads/history`). */
export function useClearHistory() {
  const qc = useQueryClient();
  const client = useClient();
  return useMutation<{ deleted: number }, unknown, void>({
    mutationFn: async () => client().delete<{ deleted: number }>('/api/downloads/history'),
    onSuccess: () => toast({ message: 'History cleared', tone: 'ok' }),
    onError: (err) => toast({ message: errorMessage(err, "Couldn't clear history"), tone: 'err' }),
    onSettled: () => refreshActivity(qc),
  });
}

/** Run the pending imports now (`POST /api/jobs/run { kind: 'import' }`). */
export function useRunImport() {
  const qc = useQueryClient();
  const client = useClient();
  return useMutation<{ ran: number }, unknown, { title: string }>({
    mutationFn: async () => client().post<{ ran: number }>('/api/jobs/run', { kind: 'import' }),
    onSuccess: (_r, { title }) => toast({ message: `Importing ${title}`, tone: 'ok' }),
    onError: (err) =>
      toast({ message: errorMessage(err, "Couldn't start the import"), tone: 'err' }),
    onSettled: () => {
      refreshActivity(qc);
      void qc.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

/** How long the Undo toast stays up before a removal is sent to the server. */
export const UNDO_MS = 5_000;

/** Download ids removed on this device but not yet sent (hidden while Undo is offered). */
export const usePendingRemovals = create<{ ids: ReadonlySet<number> }>(() => ({ ids: new Set() }));

function setHidden(ids: number[], hidden: boolean): void {
  usePendingRemovals.setState((s) => {
    const next = new Set(s.ids);
    for (const id of ids) {
      if (hidden) next.add(id);
      else next.delete(id);
    }
    return { ids: next };
  });
}

/**
 * Remove downloads with an Undo window: the rows hide at once, an Undo toast
 * shows, and the `DELETE`s go out when it expires (`UNDO_MS`) unless Undo was
 * pressed. The timer is module-level, so leaving the screen still sends them.
 */
export function useDeferredRemove() {
  const qc = useQueryClient();
  const client = useClient();
  const { state } = useAuth();
  const creds = state.status === 'authenticated' ? state.creds : null;
  return (rows: Download[], opts: { deleteFiles: boolean; label: string }): void => {
    if (rows.length === 0) return;
    const ids = rows.map((r) => r.id);
    setHidden(ids, true);
    let undone = false;
    const timer = setTimeout(() => {
      if (undone) return;
      // Signed out or switched server inside the Undo window: these rows
      // belong to the old session, so drop the removal instead of sending it
      // with the old credentials.
      if (!creds || !isLiveSession(creds)) {
        setHidden(ids, false);
        return;
      }
      const api = client();
      void Promise.allSettled(
        rows.map((r) =>
          api
            .delete(deleteDownloadPath({ ref: downloadRef(r), deleteFiles: opts.deleteFiles }))
            // Already gone on the server (housekeeping, another device): removed.
            .catch((err: unknown) => {
              if (err instanceof ApiError && err.status === 404) return null;
              throw err;
            }),
        ),
      ).then(async (results) => {
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed > 0) {
          toast({
            message:
              failed === rows.length
                ? "Couldn't remove it"
                : `Couldn't remove ${failed} of ${rows.length}`,
            tone: 'err',
          });
        }
        await qc.invalidateQueries({ queryKey: ['downloads'] });
        setHidden(ids, false);
      });
    }, UNDO_MS);
    toast({
      message: `Removed ${opts.label}`,
      tone: 'info',
      durationMs: UNDO_MS,
      action: {
        label: 'Undo',
        onPress: () => {
          undone = true;
          clearTimeout(timer);
          setHidden(ids, false);
        },
      },
    });
  };
}
