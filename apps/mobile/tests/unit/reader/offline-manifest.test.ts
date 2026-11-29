// The reader manifest is stored next to an offline download so the reader can
// open the copy with no network (the manifest query pauses offline).
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  __resetBlobUtil,
  __getWritten,
  __setDirContents,
  __setExists,
} from '../../mocks/blob-util';
import {
  downloadReadable,
  offlineManifestPath,
  readerManifestPath,
  readStoredReaderManifest,
  updateStoredReaderProgress,
  writeStoredReaderManifest,
} from '@/features/reader/lib/offline-download';
import { loadOfflineManifest, useReaderDownloads } from '@/state/readerDownloadsStore';
import type { ReaderManifest } from '@/api/schemas';

const manifest: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Berserk',
  seriesId: 1,
  volumeId: 7,
  pageCount: 3,
  progress: {
    readableKey: 'page:file:42',
    position: 0.2,
    locator: { page: 1 },
    finished: false,
    restartedFromFinish: false,
  },
};

const done = (key: string) =>
  useReaderDownloads.setState({
    downloads: { [key]: { state: 'done', pct: 100, bytes: 1, localPaths: ['reader/x/page-0'] } },
  });

beforeEach(async () => {
  __resetBlobUtil();
  await AsyncStorage.clear();
  useReaderDownloads.setState({ downloads: {} });
});

describe('stored reader manifest', () => {
  it('a finished download writes the manifest next to the files', async () => {
    const res = await downloadReadable({ manifest, serverUrl: 'https://srv', token: 't' });
    expect(res.ok).toBe(true);
    const raw = __getWritten()[readerManifestPath('page:file:42')];
    expect(raw).toBeDefined();
    expect(JSON.parse(raw!)).toEqual(manifest);
  });

  it('reads back a stored manifest, null when missing or corrupt', async () => {
    expect(await readStoredReaderManifest('page:file:42')).toBeNull();
    await writeStoredReaderManifest(manifest);
    expect(await readStoredReaderManifest('page:file:42')).toEqual(manifest);
  });

  it('mirrors committed progress into the stored manifest (finish restarts)', async () => {
    await writeStoredReaderManifest(manifest);
    __setExists(offlineManifestPath('page:file:42'), true);
    await updateStoredReaderProgress('page:file:42', 0.5, { page: 2 });
    expect((await readStoredReaderManifest('page:file:42'))?.progress).toMatchObject({
      position: 0.5,
      locator: { page: 2 },
    });
    await updateStoredReaderProgress('page:file:42', 1, { page: 3 });
    expect((await readStoredReaderManifest('page:file:42'))?.progress).toMatchObject({
      position: 0,
      finished: true,
      restartedFromFinish: true,
    });
  });

  it('does not recreate a download deleted meanwhile (no offline.json)', async () => {
    await writeStoredReaderManifest(manifest);
    const before = __getWritten()[readerManifestPath('page:file:42')];
    // The copy was removed from the phone: its offline.json is gone.
    __setExists(offlineManifestPath('page:file:42'), false);
    await updateStoredReaderProgress('page:file:42', 0.5, { page: 2 });
    expect(__getWritten()[readerManifestPath('page:file:42')]).toBe(before);
  });

  it('progress for a readable with no stored manifest writes nothing', async () => {
    await updateStoredReaderProgress('page:file:9', 0.5, { page: 2 });
    expect(__getWritten()[readerManifestPath('page:file:9')]).toBeUndefined();
  });
});

describe('loadOfflineManifest', () => {
  it('opens a finished download by file id', async () => {
    await writeStoredReaderManifest(manifest);
    done('page:file:42');
    expect(await loadOfflineManifest({ fileId: 42 })).toEqual(manifest);
  });

  it('ignores a manifest whose download is not finished', async () => {
    await writeStoredReaderManifest(manifest);
    expect(await loadOfflineManifest({ fileId: 42 })).toBeNull();
  });

  it('opens an audiobook by volume id', async () => {
    const audio: ReaderManifest = {
      ...manifest,
      readableKey: 'audio:vol:5',
      reader: 'audio',
      format: 'audio',
      contentType: 'audiobook',
      volumeId: 5,
      progress: { ...manifest.progress, readableKey: 'audio:vol:5' },
    };
    await writeStoredReaderManifest(audio);
    done('audio:vol:5');
    expect(await loadOfflineManifest({ volumeId: 5 })).toEqual(audio);
  });

  it('opens a paged volume by volume id through its stored manifest', async () => {
    await writeStoredReaderManifest(manifest);
    __setDirContents('/mock/Documents/reader', ['page_file_42']);
    done('page:file:42');
    expect(await loadOfflineManifest({ volumeId: 7 })).toEqual(manifest);
  });
});
