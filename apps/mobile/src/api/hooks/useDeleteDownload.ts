import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { patchDownloadLists, restoreDownloadLists } from './useDownloads';

/** What to remove: a bare client ref (legacy callers) or a ref + whether to delete the files. */
export type DeleteTarget = string | { ref: string; deleteFiles?: boolean | undefined };

function normalize(target: DeleteTarget): { ref: string; deleteFiles: boolean } {
  return typeof target === 'string'
    ? { ref: target, deleteFiles: true }
    : { ref: target.ref, deleteFiles: target.deleteFiles ?? true };
}

/** `DELETE /api/downloads/:ref`, with `?deleteFiles=false` to leave the torrent in the client. */
export function deleteDownloadPath(target: DeleteTarget): string {
  const { ref, deleteFiles } = normalize(target);
  return `/api/downloads/${encodeURIComponent(ref)}${deleteFiles ? '' : '?deleteFiles=false'}`;
}

/**
 * Cancel/dismiss a download by its client ref (`DELETE /api/downloads/:ref`).
 *
 * The visible row is removed optimistically so it disappears the instant the
 * user confirms - without this, the 5s `useDownloads` poll would re-add it until
 * the server confirms the delete. On error the previous cache is restored; on
 * settle the list and the Home header counts are re-validated.
 */
export function useDeleteDownload() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (target: DeleteTarget) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      await client.delete(deleteDownloadPath(target));
    },
    onMutate: async (target: DeleteTarget) => {
      const { ref } = normalize(target);
      const prev = await patchDownloadLists(qc, (rows) => rows.filter((d) => d.qbtHash !== ref));
      return { prev };
    },
    onError: (_err, _target, ctx) => restoreDownloadLists(qc, ctx?.prev),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['downloads'] });
    },
  });
}
