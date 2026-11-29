import { useCallback, useState } from 'react';
import { useBookmarks } from '@/api/hooks/useBookmarks';
import { useDeviceNoun } from '@/components/kit';
import type { SyncState } from '@/api/hooks/useReadingProgress';
import type { CreateReaderBookmark, ReaderBookmark, ReaderManifest } from '@/api/schemas';
import { useReaderToast } from './ReaderToast';
import { saveStateMessage, useSaveState } from './SaveDot';

export type ReaderSheet = 'contents' | 'display' | 'playback' | null;

/**
 * State every reader surface shares: chrome visibility, which sheet is open,
 * the reader toast, the save indicator, and the readable's bookmarks with a
 * toggle for "the place on screen".
 */
export function useReaderCommon(manifest: ReaderManifest, sync: SyncState) {
  const [chrome, setChrome] = useState(true);
  const [sheet, setSheet] = useState<ReaderSheet>(null);
  const toast = useReaderToast();
  const save = useSaveState(sync);
  // Tablets say "this iPad" / "this tablet"; phones keep "this phone".
  const device = useDeviceNoun();
  const { bookmarks, add, remove } = useBookmarks(manifest.readableKey);

  const toggleChrome = useCallback(() => setChrome((c) => !c), []);
  const onSaveInfo = useCallback(
    () => toast.show(saveStateMessage(save, device)),
    [toast, save, device],
  );

  /**
   * Remove the bookmarks matching the current place, or add one made by
   * `create` when there are none. Confirms with a toast either way.
   */
  const toggleBookmark = useCallback(
    (matches: (b: ReaderBookmark) => boolean, create: () => CreateReaderBookmark) => {
      const existing = bookmarks.filter(matches);
      if (existing.length > 0) {
        for (const b of existing) remove.mutate(b.id);
        toast.show('Bookmark removed');
        return;
      }
      add.mutate(create(), {
        onSuccess: () => toast.show('Bookmarked. Syncs to your other devices.'),
        onError: () => toast.show("Couldn't save the bookmark. Check your connection."),
      });
    },
    [bookmarks, add, remove, toast],
  );

  const deleteBookmark = useCallback(
    (b: ReaderBookmark) => {
      remove.mutate(b.id, {
        onSuccess: () => toast.show('Bookmark deleted'),
        onError: () => toast.show("Couldn't delete the bookmark. Check your connection."),
      });
    },
    [remove, toast],
  );

  return {
    chrome,
    setChrome,
    toggleChrome,
    sheet,
    setSheet,
    toast,
    save,
    onSaveInfo,
    bookmarks,
    toggleBookmark,
    deleteBookmark,
  };
}

/** "Series · Vol. 9" for volumes, else the title alone. */
export function readerTitle(manifest: ReaderManifest): string {
  return manifest.volumeLabel ? `${manifest.title} · ${manifest.volumeLabel}` : manifest.title;
}
