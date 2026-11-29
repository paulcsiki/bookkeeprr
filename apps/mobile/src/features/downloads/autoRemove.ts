// "Remove when finished": once a readable is marked finished (the reader
// reaches the end, or "Mark as read" on the series screen), delete its copy on
// this phone when the user turned the setting on. Off by default.

import type { QueryClient } from '@tanstack/react-query';
import { removeOfflineReadable, safeKey } from '@/features/reader/lib/offline-download';
import { loadOfflineSettings } from '@/features/reader/lib/offline-settings';
import { KEY as OFFLINE_KEY } from '@/features/reader/lib/useOfflineDownloads';
import { useReaderDownloads } from '@/state/readerDownloadsStore';

/**
 * Delete the finished readable's offline copy when "Remove when finished" is
 * on. Returns true when a copy was removed. Leaves in-flight downloads alone
 * (only a finished copy is freed). Best-effort: never throws.
 */
export async function removeFinishedDownload(
  readableKey: string,
  queryClient?: QueryClient,
): Promise<boolean> {
  try {
    const settings = await loadOfflineSettings();
    if (!settings.autoRemoveFinished) return false;
    const store = useReaderDownloads.getState();
    const entry = store.downloads[readableKey];
    if (entry && entry.state !== 'done') return false;
    await removeOfflineReadable(readableKey);
    store.remove(readableKey);
    store.removeBySafeKey(safeKey(readableKey));
    if (queryClient) void queryClient.invalidateQueries({ queryKey: OFFLINE_KEY });
    return true;
  } catch {
    return false;
  }
}
