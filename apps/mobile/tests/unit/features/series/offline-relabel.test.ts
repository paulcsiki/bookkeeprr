import { dropMovedAudioCopy, relabelOfflineCopy } from '@/features/series/offlineRelabel';
import { offlineManifestPath, localReadableDir } from '@/features/reader/lib/offline-download';
import { useReaderDownloads } from '@/state/readerDownloadsStore';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  __getUnlinked,
  __getWritten,
  __resetBlobUtil,
  __setExists,
} from '../../../mocks/blob-util';

beforeEach(() => {
  __resetBlobUtil();
  useReaderDownloads.setState({ downloads: {} });
});

it('relabels a file-keyed copy on disk and in the store', async () => {
  const key = 'page:file:9';
  const path = offlineManifestPath(key);
  await ReactNativeBlobUtil.fs.writeFile(
    path,
    JSON.stringify({
      type: 'comics',
      localPaths: ['reader/x/p0'],
      seriesId: 1,
      seriesName: 'A',
      volumeLabel: 'Vol. 3',
      title: 'A Vol. 3',
    }),
    'utf8',
  );
  useReaderDownloads.setState({
    downloads: {
      [key]: {
        state: 'done',
        pct: 100,
        bytes: 1,
        seriesId: 1,
        seriesName: 'A',
        volumeLabel: 'Vol. 3',
      },
    },
  });
  const found = await relabelOfflineCopy(key, {
    seriesId: 2,
    seriesName: 'B',
    volumeLabel: 'Vol. 1',
  });
  expect(found).toBe(true);
  const sidecar = JSON.parse(__getWritten()[path]!) as Record<string, unknown>;
  expect(sidecar).toMatchObject({
    seriesId: 2,
    seriesName: 'B',
    volumeLabel: 'Vol. 1',
    title: 'A Vol. 3',
  });
  expect(sidecar.localPaths).toEqual(['reader/x/p0']);
  expect(useReaderDownloads.getState().downloads[key]).toMatchObject({
    state: 'done',
    seriesId: 2,
    seriesName: 'B',
    volumeLabel: 'Vol. 1',
  });
});

it('reports nothing to relabel when there is no copy', async () => {
  expect(
    await relabelOfflineCopy('page:file:1', {
      seriesId: 2,
      seriesName: 'B',
      volumeLabel: 'Vol. 1',
    }),
  ).toBe(false);
});

it('drops the volume-keyed audio copy of the old unit', async () => {
  const key = 'audio:vol:7';
  useReaderDownloads.setState({ downloads: { [key]: { state: 'done', pct: 100, bytes: 1 } } });
  __setExists(localReadableDir(key), true);
  expect(await dropMovedAudioCopy(7)).toBe(true);
  expect(useReaderDownloads.getState().downloads[key]).toBeUndefined();
  expect(__getUnlinked()).toContain(localReadableDir(key));
  expect(await dropMovedAudioCopy(8)).toBe(false);
});
