// Keeps offline copies honest after a file is moved (re-routed) on the server.
//
// A file-keyed copy (`page:file:<id>`) still opens the right bytes, because a
// move keeps the file id; only its labels are stale, so they are rewritten in
// the on-disk sidecar and the downloads store. A volume-keyed audio copy
// (`audio:vol:<id>`) now points at a unit that no longer holds the file, so it
// is dropped.
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  localReadableDir,
  offlineManifestPath,
  type OfflineManifest,
} from '@/features/reader/lib/offline-download';
import { discardDownload, useReaderDownloads } from '@/state/readerDownloadsStore';

export type OfflineLabels = Required<
  Pick<OfflineManifest, 'seriesId' | 'seriesName' | 'volumeLabel'>
>;

/**
 * Rewrite the series and unit labels of an offline copy (sidecar on disk and
 * the store entry). Returns true when a copy was found. Best-effort: never
 * throws.
 */
export async function relabelOfflineCopy(key: string, labels: OfflineLabels): Promise<boolean> {
  const fs = ReactNativeBlobUtil.fs;
  let found = false;
  try {
    const path = offlineManifestPath(key);
    if (await fs.exists(path)) {
      const sidecar = JSON.parse(await fs.readFile(path, 'utf8')) as OfflineManifest;
      await fs.writeFile(path, JSON.stringify({ ...sidecar, ...labels }), 'utf8');
      found = true;
    }
  } catch {
    /* unreadable sidecar: the Downloads list keeps the old labels */
  }
  const entry = useReaderDownloads.getState().downloads[key];
  if (entry) {
    useReaderDownloads.setState((s) => ({
      downloads: { ...s.downloads, [key]: { ...entry, ...labels } },
    }));
    found = true;
  }
  return found;
}

/**
 * Drop the volume-keyed audio copy of a unit a file was moved out of. Returns
 * true when there was one to drop.
 */
export async function dropMovedAudioCopy(oldVolumeId: number): Promise<boolean> {
  const key = `audio:vol:${oldVolumeId}`;
  let exists = useReaderDownloads.getState().downloads[key] !== undefined;
  if (!exists) {
    try {
      exists = await ReactNativeBlobUtil.fs.exists(localReadableDir(key));
    } catch {
      exists = false;
    }
  }
  if (!exists) return false;
  await discardDownload(key);
  return true;
}
