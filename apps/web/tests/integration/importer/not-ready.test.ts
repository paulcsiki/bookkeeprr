import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { getDownload, insertDownload, updateDownload } from '@/server/db/downloads';
import { listJobsByKind } from '@/server/db/jobs';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { importDescriptor, IMPORT_NOT_READY_WINDOW_MS } from '@/server/jobs/kinds/import';
import { qbtWatchDescriptor } from '@/server/jobs/kinds/qbt-watch';
import { ImportNotReadyError } from '@/server/importer';
import {
  __resetTorrentClientForTests,
  __setTorrentClientForTests,
  type TorrentClient,
  type TorrentInfo,
} from '@/server/torrent-clients';

const failureSpy = vi.hoisted(() => vi.fn());
vi.mock('@/server/notifications', async (orig) => {
  const mod = await orig<Record<string, unknown>>();
  return { ...mod, safeNotifyFailure: failureSpy };
});

const SAMPLE_CBZ = resolve(__dirname, '../../fixtures/reader/sample.cbz');
const FILE = 'Test Series v01.cbz';

let h: SeedHandle;
let mediaPath: string;
let savePath: string;
let contentRoot: string;
let downloadId: number;

function info(): TorrentInfo {
  return {
    hash: 'abc123',
    name: 'X',
    category: 'bookkeeprr-manga',
    status: 'completed',
    progress: 1,
    sizeBytes: 10,
    completedBytes: 10,
    downloadSpeed: 0,
    eta: null,
    seeds: 0,
    addedAt: null,
    contentRoot,
    ratio: 0,
    seedingSeconds: null,
    rawState: 'started complete',
  };
}

function fakeClient(): TorrentClient & { removed: string[] } {
  const removed: string[] = [];
  return {
    kind: 'rtorrent',
    label: 'rTorrent',
    removed,
    test: async () => ({ version: '1' }),
    add: async () => {},
    listByCategory: async () => [info()],
    listByHashes: async () => [info()],
    files: async () => [{ name: FILE, size: 10 }],
    pause: async () => {},
    resume: async () => {},
    pauseAll: async () => {},
    remove: async (hash) => {
      removed.push(hash);
    },
    mapPath: (p) => p.replace(/^\/data\/torrents/, savePath),
  };
}

beforeEach(async () => {
  failureSpy.mockClear();
  h = await seedDb();
  await seedDefaultIndexer();
  mediaPath = mkdtempSync(join(tmpdir(), 'bk-media-'));
  savePath = mkdtempSync(join(tmpdir(), 'bk-save-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = mediaPath;
  contentRoot = '/data/torrents/X';
  const cur = await torrentClientSetting.get();
  await torrentClientSetting.set({
    ...cur,
    kind: 'rtorrent',
    rtorrent: { url: 'http://rt.local/RPC2', username: '', password: '' },
  });
  const releaseId = await upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: 'g-not-ready',
    seriesId: h.seriesId,
    title: 't',
    link: 'magnet:?xt=urn:btih:abc123',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
    groupName: 'Group',
  });
  downloadId = await insertDownload({
    releaseId,
    client: 'rtorrent',
    clientRef: 'abc123',
    status: 'completed',
  });
  await updateDownload(downloadId, { completedAt: new Date() });
  __setTorrentClientForTests(fakeClient());
});

afterEach(() => {
  __resetTorrentClientForTests();
  rmSync(mediaPath, { recursive: true, force: true });
  rmSync(savePath, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  h.cleanup();
});

const runJob = () => importDescriptor.handler({ downloadId }, {} as never);

describe('import failures shown to members', () => {
  it('redact credentials the torrent client echoed into the stored error', async () => {
    __setTorrentClientForTests({
      ...fakeClient(),
      listByHashes: async () => {
        throw new Error('fetch failed for http://admin:hunter2@rt.local/RPC2');
      },
      files: async () => {
        throw new Error('fetch failed for http://admin:hunter2@rt.local/RPC2');
      },
    });
    await runJob().catch(() => undefined);
    const d = await getDownload(downloadId);
    expect(d!.error ?? '').not.toContain('hunter2');
  });
});

describe('import while the client is still moving files', () => {
  it('importDownload throws ImportNotReadyError on a not-ready payload', async () => {
    const { importDownload } = await import('@/server/importer');
    await expect(importDownload(downloadId)).rejects.toBeInstanceOf(ImportNotReadyError);
  });

  it('missing files within the window leave the download completed with a not-ready error and no failure notification', async () => {
    const result = await runJob();
    expect(result).toEqual({ imported: [], skipped: [], conflicts: [], failed: [] });
    const d = await getDownload(downloadId);
    expect(d!.status).toBe('completed');
    expect(d!.error).toMatch(/^not-ready: files-not-ready:/);
    expect(failureSpy).not.toHaveBeenCalled();
  });

  it('the watcher re-enqueues the import and it succeeds once the files appear at the new (moved) path', async () => {
    await runJob();
    expect((await getDownload(downloadId))!.status).toBe('completed');

    // rTorrent finishes its move: new root, files present at the mapped path.
    contentRoot = '/data/torrents/manga/X';
    mkdirSync(join(savePath, 'manga', 'X'), { recursive: true });
    copyFileSync(SAMPLE_CBZ, join(savePath, 'manga', 'X', FILE));

    const before = (await listJobsByKind('import')).length;
    const tick = await qbtWatchDescriptor.handler({}, {} as never);
    expect(tick.importsEnqueued).toBe(1);
    expect((await listJobsByKind('import')).length).toBe(before + 1);
    // A second tick must not double-enqueue.
    const tick2 = await qbtWatchDescriptor.handler({}, {} as never);
    expect(tick2.importsEnqueued).toBe(0);

    await runJob();
    expect((await getDownload(downloadId))!.status).toBe('imported');
    expect(failureSpy).not.toHaveBeenCalled();
  });

  it('after 30 minutes the download fails with both paths in the error', async () => {
    await updateDownload(downloadId, {
      completedAt: new Date(Date.now() - IMPORT_NOT_READY_WINDOW_MS - 60_000),
    });
    await expect(runJob()).rejects.toThrow(/files-not-ready/);
    const d = await getDownload(downloadId);
    expect(d!.status).toBe('failed');
    expect(d!.error).toContain('/data/torrents/X');
    expect(d!.error).toContain(join(savePath, 'X'));
    expect(failureSpy).toHaveBeenCalledTimes(1);
  });

  it('a null completedAt falls back to addedAt for the window', async () => {
    const { getDb } = await import('@/server/db/client');
    const { downloads } = await import('@/server/db/schema');
    const { eq } = await import('drizzle-orm');
    getDb()
      .update(downloads)
      .set({
        completedAt: null,
        addedAt: new Date(Date.now() - IMPORT_NOT_READY_WINDOW_MS - 60_000),
      })
      .where(eq(downloads.id, downloadId))
      .run();
    await expect(runJob()).rejects.toThrow(/files-not-ready/);
    const d = await getDownload(downloadId);
    expect(d!.status).toBe('failed');
    expect(d!.error).toMatch(/files-not-ready/);
  });

  it('after_import cleanup removes the torrent for rtorrent downloads too', async () => {
    const { torrentCleanupSetting } = await import('@/server/db/settings/library');
    await torrentCleanupSetting.set({ mode: 'after_import', deleteFiles: false });
    mkdirSync(join(savePath, 'X'), { recursive: true });
    copyFileSync(SAMPLE_CBZ, join(savePath, 'X', FILE));
    const client = fakeClient();
    __setTorrentClientForTests(client);
    await runJob();
    expect((await getDownload(downloadId))!.status).toBe('imported');
    expect(client.removed).toEqual(['abc123']);
  });
});
