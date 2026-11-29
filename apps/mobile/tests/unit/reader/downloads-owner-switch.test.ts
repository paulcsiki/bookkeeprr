/**
 * N8-4: an account switch while a download runs: the cancelled run's late
 * writes never land in the new account's index, and the first account finds
 * its entry again when it comes back (after an expiry, say).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReaderManifest } from '@/api/schemas';

const mockDownload = jest.fn();
jest.mock('@/features/reader/lib/offline-download', () => ({
  downloadReadable: (...args: unknown[]) => mockDownload(...args),
  freeDiskFraction: jest.fn().mockResolvedValue(0.9),
  networkAllowsDownload: jest.fn().mockResolvedValue(true),
  enumerateOfflineReadables: jest.fn().mockResolvedValue([{ readableKey: 'page_file_42' }]),
  wipeExpiredOfflineReadables: jest.fn().mockResolvedValue([]),
  deleteOfflineReadable: jest.fn().mockResolvedValue(undefined),
  sweepOrphanOfflineDirs: jest.fn().mockResolvedValue(undefined),
  sweepChunkLeftovers: jest.fn().mockResolvedValue(undefined),
  safeKey: (k: string) => k.replace(/[^A-Za-z0-9_-]/g, '_'),
}));
const mockGet = jest.fn();
jest.mock('@/api/client', () => ({ createApiClient: () => ({ get: mockGet }) }));

import {
  DOWNLOADS_MIGRATED_KEY,
  downloadReadable,
  downloadsStorageKey,
  setDownloadsOwner,
  useReaderDownloads,
} from '@/state/readerDownloadsStore';
import { __resetDownloadsOwner, ownerSlug } from '@/state/downloadsOwner';
import { offlineFailSub } from '@/features/downloads/offlineSupport';

const KEY = 'page:file:42';
const A = { serverUrl: 'https://srv', userId: 1 };
const B = { serverUrl: 'https://srv', userId: 2 };
const manifest: ReaderManifest = {
  readableKey: KEY,
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Saga',
  seriesId: 1,
  volumeId: 7,
  pageCount: 3,
  progress: {
    readableKey: KEY,
    position: 0,
    locator: null,
    finished: false,
    restartedFromFinish: false,
  },
};
const bDone = {
  state: 'done',
  pct: 100,
  bytes: 9,
  localPaths: ['reader/@b/page_file_42/p0'],
  title: "B's copy",
};

beforeEach(async () => {
  __resetDownloadsOwner();
  await AsyncStorage.clear();
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  useReaderDownloads.setState({ downloads: {} });
  mockGet.mockReset().mockResolvedValue(manifest);
  mockDownload.mockReset();
});

it("a download cancelled by an account switch never writes into the new account's index", async () => {
  await setDownloadsOwner(A);
  await AsyncStorage.setItem(downloadsStorageKey(ownerSlug(B))!, JSON.stringify({ [KEY]: bDone }));
  let started!: () => void;
  const running = new Promise<void>((r) => (started = r));
  mockDownload.mockImplementation(
    async (args: {
      onProgress?: (p: number, b: number) => void;
      onTask?: (c: () => void) => void;
    }) => {
      await new Promise<void>((_res, reject) => {
        args.onTask?.(() => reject(new Error('canceled')));
        started();
      });
      args.onProgress?.(90, 900); // a late write after the switch
      return { ok: true, localPaths: ['/d/p0'] };
    },
  );
  const run = downloadReadable(KEY, { serverUrl: 'https://srv', token: 't', title: "A's copy" });
  await running;
  await setDownloadsOwner(B);
  await run;
  expect(useReaderDownloads.getState().downloads[KEY]).toMatchObject({
    state: 'done',
    title: "B's copy",
  });
  const bStored = JSON.parse((await AsyncStorage.getItem(downloadsStorageKey(ownerSlug(B))!))!);
  expect(bStored[KEY].title).toBe("B's copy");
  // A's own index still has its entry for when A comes back.
  const aStored = JSON.parse((await AsyncStorage.getItem(downloadsStorageKey(ownerSlug(A))!))!);
  expect(aStored[KEY].title).toBe("A's copy");
});

it('the same account signing in again after an expiry gets its index back', async () => {
  await setDownloadsOwner(A);
  useReaderDownloads.getState().enqueue(KEY, { title: "A's copy" });
  useReaderDownloads.getState().complete(KEY, ['reader/@a/page_file_42/p0']);
  await setDownloadsOwner(null); // the session expired
  expect(useReaderDownloads.getState().downloads).toEqual({});
  await expect(downloadReadable(KEY, { serverUrl: 'https://srv', token: 't' })).resolves.toEqual({
    ok: false,
    reason: 'not-signed-in',
  });
  await setDownloadsOwner(A);
  expect(useReaderDownloads.getState().downloads[KEY]).toMatchObject({
    state: 'done',
    title: "A's copy",
  });
});

it('a download refused for an unknown account says why (N8-3)', () => {
  expect(offlineFailSub('not-signed-in')).toBe(
    'Still checking your account. Try again in a moment.',
  );
});
