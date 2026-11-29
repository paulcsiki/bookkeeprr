import { errorCodes, isErrorWithCode, keepLocalCopy, pick } from '@react-native-documents/picker';
import { MAX_TORRENT_BYTES, type TorrentFile } from '@/api/hooks/useManualGrab';

export type PickTorrentResult =
  | { kind: 'picked'; file: TorrentFile }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string };

/**
 * Let the user pick a `.torrent` file (iOS Files / Android system picker) and
 * copy it into the app's cache so it can be uploaded as a plain `file://` part.
 * Any file can be picked (Android often has no MIME type for .torrent); the
 * name and size are checked here and the server checks the contents.
 */
export async function pickTorrentFile(): Promise<PickTorrentResult> {
  try {
    const [res] = await pick({ mode: 'import' });
    if (!res) return { kind: 'cancelled' };
    const name = res.name ?? 'upload.torrent';
    if (!/\.torrent$/i.test(name)) {
      return { kind: 'error', message: 'Pick a .torrent file.' };
    }
    if (res.size === 0) return { kind: 'error', message: 'That .torrent file is empty.' };
    if (res.size != null && res.size > MAX_TORRENT_BYTES) {
      return { kind: 'error', message: 'The .torrent file must be smaller than 2 MiB.' };
    }
    const [copy] = await keepLocalCopy({
      files: [{ uri: res.uri, fileName: name }],
      destination: 'cachesDirectory',
    });
    if (!copy || copy.status !== 'success') {
      return { kind: 'error', message: "Couldn't read that file." };
    }
    return { kind: 'picked', file: { uri: copy.localUri, name } };
  } catch (e) {
    if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED)
      return { kind: 'cancelled' };
    return { kind: 'error', message: "Couldn't open the file picker." };
  }
}
