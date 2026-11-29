import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { getDownload, insertDownload } from '@/server/db/downloads';
import { getDb } from '@/server/db/client';
import { downloads } from '@/server/db/schema';
import { torrentCleanupSetting } from '@/server/db/settings/library';
import { housekeepingDescriptor, type HousekeepingResult } from '@/server/jobs/kinds/housekeeping';
import { enqueueJob, getJob } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import {
  __resetTorrentClientForTests,
  __setTorrentClientForTests,
  type TorrentClient,
  type TorrentInfo,
} from '@/server/torrent-clients';

let h: SeedHandle;
let tmpConfig: string;
let removed: { hash: string; deleteFiles: boolean }[];

function info(hash: string, ratio: number, seedingSeconds: number | null): TorrentInfo {
  return {
    hash,
    name: 'x',
    category: 'bookkeeprr-manga',
    status: 'completed',
    progress: 1,
    sizeBytes: 100,
    completedBytes: 100,
    downloadSpeed: 0,
    eta: null,
    seeds: 0,
    addedAt: null,
    contentRoot: '/x',
    ratio,
    seedingSeconds,
    rawState: 'started complete',
  };
}

function install(torrents: TorrentInfo[]): void {
  const c: TorrentClient = {
    kind: 'rtorrent',
    label: 'rTorrent',
    test: async () => ({ version: '1' }),
    add: async () => {},
    listByCategory: async () => torrents,
    listByHashes: async () => torrents,
    files: async () => [],
    pause: async () => {},
    resume: async () => {},
    pauseAll: async () => {},
    remove: async (hash, opts) => {
      removed.push({ hash, deleteFiles: opts.deleteFiles });
    },
    mapPath: (p) => p,
  };
  __setTorrentClientForTests(c);
}

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  removed = [];
  tmpConfig = mkdtempSync(join(tmpdir(), 'bk-hk-rt-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpConfig;
});

afterEach(() => {
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  __resetTorrentClientForTests();
  h.cleanup();
  rmSync(tmpConfig, { recursive: true, force: true });
});

async function seedImported(hash: string, importedAt: Date = new Date()): Promise<number> {
  const releaseId = await upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: `g-${hash}`,
    seriesId: h.seriesId,
    title: 't',
    link: '',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  const id = await insertDownload({
    releaseId,
    client: 'rtorrent',
    clientRef: hash,
    status: 'imported',
  });
  await getDb().update(downloads).set({ importedAt }).where(eq(downloads.id, id));
  return id;
}

async function run(): Promise<HousekeepingResult> {
  const id = await enqueueJob('housekeeping', {});
  await runOnce(housekeepingDescriptor);
  return JSON.parse((await getJob(id))!.resultJson!) as HousekeepingResult;
}

describe('housekeeping cleanup on rTorrent', () => {
  it('after_ratio removes an rTorrent torrent past the ratio', async () => {
    await torrentCleanupSetting.set({ mode: 'after_ratio', ratio: 2, deleteFiles: true });
    const a = await seedImported('aaaa');
    const b = await seedImported('bbbb');
    install([info('aaaa', 3, null), info('bbbb', 1, null)]);
    const r = await run();
    expect(removed).toEqual([{ hash: 'aaaa', deleteFiles: true }]);
    expect(r.torrentsRemoved).toBe(1);
    // The removed torrent's row is detached (no longer a switch leftover); the other stays.
    expect((await getDownload(a))?.detachedAt).toBeInstanceOf(Date);
    expect((await getDownload(b))?.detachedAt).toBeNull();
  });

  it('after_seed_time falls back to importedAt when seedingSeconds is null', async () => {
    await torrentCleanupSetting.set({
      mode: 'after_seed_time',
      seedMinutes: 60,
      deleteFiles: false,
    });
    await seedImported('old1', new Date(Date.now() - 2 * 3600 * 1000));
    await seedImported('new1', new Date(Date.now() - 60 * 1000));
    install([info('old1', 0, null), info('new1', 0, null)]);
    const r = await run();
    expect(removed.map((x) => x.hash)).toEqual(['old1']);
    expect(r.torrentsRemoved).toBe(1);
  });

  it('ignores detached rows', async () => {
    await torrentCleanupSetting.set({ mode: 'after_ratio', ratio: 1, deleteFiles: false });
    const id = await seedImported('dddd');
    await getDb().update(downloads).set({ detachedAt: new Date() }).where(eq(downloads.id, id));
    install([info('dddd', 9, null)]);
    const r = await run();
    expect(removed).toEqual([]);
    expect(r.torrentsRemoved).toBe(0);
  });
});
