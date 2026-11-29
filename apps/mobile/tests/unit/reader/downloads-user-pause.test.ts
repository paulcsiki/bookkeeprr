import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReaderManifest } from '@/api/schemas';

const mockDownload = jest.fn();
const mockNetworkAllows = jest.fn().mockResolvedValue(true);
jest.mock('@/features/reader/lib/offline-download', () => ({
  downloadReadable: (...args: unknown[]) => mockDownload(...args),
  freeDiskFraction: jest.fn().mockResolvedValue(0.9),
  networkAllowsDownload: (...args: unknown[]) => mockNetworkAllows(...args),
  enumerateOfflineReadables: jest.fn().mockResolvedValue([]),
  wipeExpiredOfflineReadables: jest.fn().mockResolvedValue([]),
  deleteOfflineReadable: jest.fn().mockResolvedValue(undefined),
  safeKey: (k: string) => k.replace(/[^A-Za-z0-9_-]/g, '_'),
}));

const mockGet = jest.fn();
jest.mock('@/api/client', () => ({
  createApiClient: () => ({ get: mockGet }),
}));

import {
  useReaderDownloads,
  downloadReadable,
  pauseDownload,
  pauseAllDownloads,
  retryDownload,
  resumeInterruptedDownloads,
  reduceFail,
  reducePause,
  shouldAutoResume,
  reduceComplete,
  type DownloadEntry,
} from '@/state/readerDownloadsStore';

const KEY = 'page:file:42';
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
const creds = { serverUrl: 'https://srv.example', token: 'tok-1' };

beforeEach(async () => {
  await AsyncStorage.clear();
  useReaderDownloads.setState({ downloads: {} });
  mockDownload.mockReset();
  mockGet.mockReset();
  mockGet.mockResolvedValue(manifest);
  mockNetworkAllows.mockResolvedValue(true);
});

/** A download that hangs until its registered cancel is called. */
function holdable(): Promise<void> {
  let markStarted!: () => void;
  const started = new Promise<void>((r) => {
    markStarted = r;
  });
  mockDownload.mockImplementation(
    async (args: {
      onProgress?: (p: number, b: number) => void;
      onTask?: (cancel: () => void) => void;
    }) => {
      args.onProgress?.(30, 3000);
      await new Promise<void>((_res, reject) => {
        args.onTask?.(() => reject(new Error('canceled')));
        markStarted();
      });
      return { ok: true, localPaths: ['/d/p0'] };
    },
  );
  return started;
}

const entry = (patch: Partial<DownloadEntry>): DownloadEntry => ({
  state: 'paused',
  pct: 10,
  bytes: 10,
  ...patch,
});

describe('reducers', () => {
  it('reduceFail records the reason and clears an old one', () => {
    const m = { k: entry({ state: 'downloading' }) };
    expect(reduceFail(m, 'k', 'wifi-required').k?.failReason).toBe('wifi-required');
    expect(reduceFail({ k: entry({ failReason: 'x' }) }, 'k').k?.failReason).toBeUndefined();
  });

  it('reducePause marks a user pause and a system pause keeps it', () => {
    const m = reducePause({ k: entry({ state: 'downloading' }) }, 'k', true);
    expect(m.k).toMatchObject({ state: 'paused', userPaused: true });
    expect(reducePause(m, 'k').k?.userPaused).toBe(true);
  });

  it('shouldAutoResume skips user pauses and retries Wi-Fi waits only', () => {
    expect(shouldAutoResume(entry({}))).toBe(true);
    expect(shouldAutoResume(entry({ userPaused: true }))).toBe(false);
    expect(shouldAutoResume(entry({ state: 'error', failReason: 'wifi-required' }))).toBe(true);
    expect(shouldAutoResume(entry({ state: 'error', failReason: 'download-failed' }))).toBe(false);
    expect(shouldAutoResume(entry({ state: 'done' }))).toBe(false);
    // An expired sign-in waits for the user instead of failing again on every foreground.
    expect(shouldAutoResume(entry({ state: 'paused', failReason: 'unauthorized' }))).toBe(false);
  });

  it('reduceComplete keeps the pages left to the server and drops a stale reason', () => {
    const m = reduceComplete(
      { k: entry({ failReason: 'size-mismatch' }) },
      'k',
      ['p'],
      ['a.xhtml'],
    );
    expect(m.k).toMatchObject({ state: 'done', skippedEntries: ['a.xhtml'] });
    expect(m.k?.failReason).toBeUndefined();
    expect(reduceComplete(m, 'k', ['p']).k?.skippedEntries).toBeUndefined();
  });
});

describe('user pause', () => {
  it('cancels a running download, keeps its bytes and flags it user-paused', async () => {
    const started = holdable();
    const run = downloadReadable(KEY, { title: 'Saga', seriesId: 1, ...creds });
    await started;
    pauseDownload(KEY);
    const res = await run;
    expect(res.ok).toBe(false);
    expect(mockDownload).toHaveBeenCalledTimes(1);
    expect(useReaderDownloads.getState().downloads[KEY]).toMatchObject({
      state: 'paused',
      userPaused: true,
      pct: 30,
      bytes: 3000,
      seriesId: 1,
    });
  });

  it('resume triggers leave a user-paused entry alone; Retry restarts it', async () => {
    useReaderDownloads.setState({
      downloads: { [KEY]: entry({ userPaused: true, title: 'Saga', seriesId: 1 }) },
    });
    mockDownload.mockResolvedValue({ ok: true, localPaths: ['/d/p0'] });
    await resumeInterruptedDownloads(creds);
    expect(mockDownload).not.toHaveBeenCalled();

    await retryDownload(KEY, creds);
    expect(mockDownload).toHaveBeenCalledTimes(1);
    const done = useReaderDownloads.getState().downloads[KEY];
    expect(done?.state).toBe('done');
    expect(done?.userPaused).toBeUndefined();
    expect(done?.seriesId).toBe(1);
  });

  it('pauseAllDownloads pauses every unfinished entry and leaves done ones', () => {
    useReaderDownloads.setState({
      downloads: {
        a: entry({ state: 'queued' }),
        b: entry({ state: 'error' }),
        c: entry({ state: 'done', pct: 100 }),
      },
    });
    pauseAllDownloads();
    const d = useReaderDownloads.getState().downloads;
    expect(d.a).toMatchObject({ state: 'paused', userPaused: true });
    expect(d.b).toMatchObject({ state: 'paused', userPaused: true });
    expect(d.c?.state).toBe('done');
  });
});

describe('Wi-Fi only', () => {
  it('fails with wifi-required on mobile data, and a resume picks it up on Wi-Fi', async () => {
    mockNetworkAllows.mockResolvedValueOnce(false);
    const res = await downloadReadable(KEY, { title: 'Saga', ...creds });
    expect(res).toEqual({ ok: false, reason: 'wifi-required' });
    expect(useReaderDownloads.getState().downloads[KEY]).toMatchObject({
      state: 'error',
      failReason: 'wifi-required',
    });

    mockDownload.mockResolvedValue({ ok: true, localPaths: ['/d/p0'] });
    await resumeInterruptedDownloads(creds);
    expect(useReaderDownloads.getState().downloads[KEY]?.state).toBe('done');
  });
});
