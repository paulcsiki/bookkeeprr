// Rename all (admin): a dry-run preview of every series whose files or folder
// would move under the current naming templates, and Apply, which enqueues a
// background job (progress in Activity).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';

export const RenameAllPreview = z.object({
  series: z.array(
    z.object({
      seriesId: z.number().int(),
      title: z.string(),
      folder: z.object({ current: z.string(), proposed: z.string(), changed: z.boolean() }),
      files: z.array(
        z.object({
          libraryFileId: z.number().int(),
          currentPath: z.string(),
          proposedPath: z.string(),
        }),
      ),
    }),
  ),
  seriesChanged: z.number().int(),
  totalChanges: z.number().int(),
});
export type RenameAllPreview = z.infer<typeof RenameAllPreview>;

export const RENAME_ALL_KEY = ['library-rename-all'] as const;

/** The whole-library preview gets five minutes instead of the default 30 s. */
export const RENAME_ALL_PREVIEW_TIMEOUT_MS = 300_000;

export function useRenameAllPreview(enabled: boolean) {
  const { state, signOut } = useAuth();
  return useQuery({
    queryKey: RENAME_ALL_KEY,
    enabled: enabled && state.status === 'authenticated',
    staleTime: 0,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      // The preview plans every series on the server (DB and disk work per
      // series), which can pass the default 30 s on a large library on a NAS.
      return RenameAllPreview.parse(
        await client.get('/api/library/rename-all', { timeoutMs: RENAME_ALL_PREVIEW_TIMEOUT_MS }),
      );
    },
  });
}

/** Result of Apply: started, or another rename-all is already running. */
export type RenameAllStart = { started: true; jobId: number } | { started: false; jobId: number };

export function useApplyRenameAll() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<RenameAllStart> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        const r = await client.post<{ jobId: number }>('/api/library/rename-all', {});
        return { started: true, jobId: r.jobId };
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const id = (e.body as { existingJobId?: number } | null)?.existingJobId ?? 0;
          return { started: false, jobId: id };
        }
        throw e;
      }
    },
    onSuccess: () => {
      // The job moves files in the background; refresh what shows paths and
      // the Activity list now, and the preview next time it opens.
      void qc.invalidateQueries({ queryKey: RENAME_ALL_KEY });
      void qc.invalidateQueries({ queryKey: ['library'] });
      void qc.invalidateQueries({ queryKey: ['series'] });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}
