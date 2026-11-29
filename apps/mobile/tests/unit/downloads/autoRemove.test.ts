import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient } from '@tanstack/react-query';

const mockRemove = jest.fn().mockResolvedValue(undefined);
jest.mock('@/features/reader/lib/offline-download', () => {
  const actual = jest.requireActual('@/features/reader/lib/offline-download');
  return { ...actual, removeOfflineReadable: (...a: unknown[]) => mockRemove(...a) };
});

import { removeFinishedDownload } from '@/features/downloads/autoRemove';
import { saveOfflineSettings } from '@/features/reader/lib/offline-settings';
import { useReaderDownloads } from '@/state/readerDownloadsStore';

const KEY = 'page:file:9';

beforeEach(async () => {
  await AsyncStorage.clear();
  mockRemove.mockClear();
  useReaderDownloads.setState({
    downloads: { [KEY]: { state: 'done', pct: 100, bytes: 5, localPaths: ['/d/p'] } },
  });
});

const setting = (on: boolean) =>
  saveOfflineSettings({ autoDownloadNext: true, wifiOnly: true, autoRemoveFinished: on });

it('does nothing while the setting is off (the default)', async () => {
  expect(await removeFinishedDownload(KEY)).toBe(false);
  expect(mockRemove).not.toHaveBeenCalled();
  expect(useReaderDownloads.getState().downloads[KEY]).toBeDefined();
});

it('deletes the copy, drops the entry and refreshes the list when on', async () => {
  await setting(true);
  const qc = new QueryClient();
  const spy = jest.spyOn(qc, 'invalidateQueries');
  expect(await removeFinishedDownload(KEY, qc)).toBe(true);
  expect(mockRemove).toHaveBeenCalledWith(KEY);
  expect(useReaderDownloads.getState().downloads[KEY]).toBeUndefined();
  expect(spy).toHaveBeenCalledWith({ queryKey: ['offline-downloads'] });
});

it('leaves an in-flight download alone', async () => {
  await setting(true);
  useReaderDownloads.setState({
    downloads: { [KEY]: { state: 'downloading', pct: 40, bytes: 5 } },
  });
  expect(await removeFinishedDownload(KEY)).toBe(false);
  expect(mockRemove).not.toHaveBeenCalled();
});

it('never throws when the delete fails', async () => {
  await setting(true);
  mockRemove.mockRejectedValueOnce(new Error('io'));
  await expect(removeFinishedDownload(KEY)).resolves.toBe(false);
});
