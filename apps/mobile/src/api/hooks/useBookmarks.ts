import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BOOKMARK_EXCERPT_MAX, BOOKMARK_LABEL_MAX, truncateBookmarkText } from '@bookkeeprr/types';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import {
  ReaderBookmark,
  ReaderBookmarkList,
  type CreateReaderBookmark,
  type ReaderBookmark as ReaderBookmarkT,
} from '@/api/schemas';
import { getDeviceName } from '@/lib/device-id';

const path = (readableKey: string) => `/api/reader/bookmarks/${encodeURIComponent(readableKey)}`;

export const bookmarksQueryKey = (readableKey: string) => ['reader-bookmarks', readableKey];

/**
 * The caller's bookmarks for one readable (`GET/POST /api/reader/bookmarks/
 * {readableKey}`, `DELETE .../{id}`; all accept the Bearer token). Adding or
 * removing a bookmark updates the cached list right away and refetches after.
 * Failures (e.g. offline) surface through `add.isError` / `remove.isError`.
 */
export function useBookmarks(readableKey: string) {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  const enabled = state.status === 'authenticated' && readableKey !== '';
  const client = () => {
    if (state.status !== 'authenticated') throw new Error('unauthenticated');
    return createApiClient(state.creds, { onAuthFail: () => signOut() });
  };
  const key = bookmarksQueryKey(readableKey);

  const list = useQuery({
    enabled,
    queryKey: key,
    queryFn: async () => ReaderBookmarkList.parse(await client().get(path(readableKey))).bookmarks,
  });

  const add = useMutation({
    mutationFn: async (body: CreateReaderBookmark) =>
      ReaderBookmark.parse(
        await client().post(path(readableKey), {
          ...body,
          // Labels come from chapter titles, which can exceed the stored limit.
          label: truncateBookmarkText(body.label, BOOKMARK_LABEL_MAX),
          ...(body.excerpt != null
            ? { excerpt: truncateBookmarkText(body.excerpt, BOOKMARK_EXCERPT_MAX) }
            : {}),
          deviceName: body.deviceName ?? (getDeviceName() || null),
        }),
      ),
    onSuccess: (created) => {
      qc.setQueryData<ReaderBookmarkT[]>(key, (old) =>
        [...(old ?? []), created].sort((a, b) => a.position - b.position),
      );
      void qc.invalidateQueries({ queryKey: key });
    },
  });

  const remove = useMutation({
    mutationFn: async (id: number) => {
      await client().delete(`${path(readableKey)}/${id}`);
      return id;
    },
    onSuccess: (id) => {
      qc.setQueryData<ReaderBookmarkT[]>(key, (old) => (old ?? []).filter((b) => b.id !== id));
      void qc.invalidateQueries({ queryKey: key });
    },
  });

  return { bookmarks: list.data ?? [], isLoading: list.isLoading, add, remove };
}
