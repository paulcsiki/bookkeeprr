'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReaderBookmark, ReaderBookmarkList, ReaderLocator } from '@bookkeeprr/types';
import { apiFetch } from '@/lib/api-fetch';
import { getDeviceName } from '@/lib/device-id';

/** What the reader knows about the place being bookmarked. */
export type BookmarkDraft = {
  position: number;
  locator: ReaderLocator;
  /** The human "where": `Page 34`, `Chapter 3 · 41%`. */
  label: string;
  /** The "what": chapter title, short quote. */
  excerpt?: string | null;
};

function url(readableKey: string, id?: number): string {
  const base = `/api/reader/bookmarks/${encodeURIComponent(readableKey)}`;
  return id === undefined ? base : `${base}/${id}`;
}

export function bookmarksQueryKey(readableKey: string): readonly unknown[] {
  return ['reader-bookmarks', readableKey];
}

export type UseBookmarks = {
  bookmarks: ReaderBookmark[];
  isLoading: boolean;
  add: (draft: BookmarkDraft) => void;
  remove: (b: ReaderBookmark) => void;
  /**
   * Toggle the bookmark for the current place: removes every bookmark that
   * `matches` the place, otherwise saves `draft`.
   */
  toggle: (draft: BookmarkDraft, matches: (b: ReaderBookmark) => boolean) => void;
};

/**
 * Server-side reader bookmarks for one readable (shared across the user's
 * devices). Mutations update the cached list optimistically and invalidate it
 * when they settle, so the top-bar state flips immediately.
 */
export function useBookmarks(readableKey: string): UseBookmarks {
  const qc = useQueryClient();
  const key = bookmarksQueryKey(readableKey);

  const query = useQuery<ReaderBookmarkList>({
    queryKey: key,
    enabled: readableKey !== '',
    queryFn: async () => {
      const r = await apiFetch(url(readableKey));
      if (!r.ok) throw new Error(`bookmarks fetch failed: HTTP ${r.status}`);
      return (await r.json()) as ReaderBookmarkList;
    },
  });

  const setList = useCallback(
    (fn: (list: ReaderBookmark[]) => ReaderBookmark[]) =>
      qc.setQueryData<ReaderBookmarkList>(bookmarksQueryKey(readableKey), (old) => ({
        bookmarks: fn(old?.bookmarks ?? []),
      })),
    [qc, readableKey],
  );

  const addMutation = useMutation({
    mutationFn: async (draft: BookmarkDraft) => {
      const r = await apiFetch(url(readableKey), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          position: draft.position,
          locator: draft.locator,
          label: draft.label,
          excerpt: draft.excerpt ?? null,
          deviceName: getDeviceName() || null,
        }),
      });
      if (!r.ok) throw new Error(`bookmark save failed: HTTP ${r.status}`);
      return (await r.json()) as ReaderBookmark;
    },
    onMutate: (draft) => {
      const temp: ReaderBookmark = {
        id: -Date.now(),
        readableKey,
        position: draft.position,
        locator: draft.locator,
        label: draft.label,
        excerpt: draft.excerpt ?? null,
        note: null,
        deviceName: getDeviceName() || null,
        createdAt: new Date().toISOString(),
      };
      setList((l) => [...l, temp].sort((a, b) => a.position - b.position));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  const removeMutation = useMutation({
    mutationFn: async (b: ReaderBookmark) => {
      if (b.id < 0) return; // optimistic row not yet saved
      const r = await apiFetch(url(readableKey, b.id), { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw new Error(`bookmark delete failed: HTTP ${r.status}`);
    },
    onMutate: (b) => setList((l) => l.filter((x) => x.id !== b.id)),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  const bookmarks = query.data?.bookmarks ?? [];
  const { mutate: addMutate } = addMutation;
  const { mutate: removeMutate } = removeMutation;

  const toggle = useCallback(
    (draft: BookmarkDraft, matches: (b: ReaderBookmark) => boolean) => {
      const hits = bookmarks.filter(matches);
      if (hits.length > 0) hits.forEach((b) => removeMutate(b));
      else addMutate(draft);
    },
    [bookmarks, addMutate, removeMutate],
  );

  return {
    bookmarks,
    isLoading: query.isLoading,
    add: addMutate,
    remove: removeMutate,
    toggle,
  };
}
