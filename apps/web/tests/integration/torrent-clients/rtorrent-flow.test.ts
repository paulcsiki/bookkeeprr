/**
 * End-to-end rTorrent flow against an in-process XML-RPC fake, using the real
 * client, fetcher, settings, grabber, watcher, importer and housekeeping:
 * grab -> downloading -> paused -> resumed -> completed -> rTorrent moves the
 * files -> import -> after_ratio cleanup removes exactly this torrent's files.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { startFakeRtorrent, type FakeRtorrent } from '../../helpers/fake-rtorrent';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { getDownload } from '@/server/db/downloads';
import { getDb } from '@/server/db/client';
import { libraryFiles } from '@/server/db/schema';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { torrentCleanupSetting } from '@/server/db/settings/library';
import { grabRelease } from '@/server/grabber';
import { qbtWatchDescriptor } from '@/server/jobs/kinds/qbt-watch';
import { importDescriptor } from '@/server/jobs/kinds/import';
import { housekeepingDescriptor, type HousekeepingResult } from '@/server/jobs/kinds/housekeeping';
import { enqueueJob, getJob } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import { getTorrentClient } from '@/server/torrent-clients';

vi.mock('@/server/notifications', async (orig) => {
  const mod = await orig<Record<string, unknown>>();
  return { ...mod, notify: vi.fn(async () => {}), safeNotifyFailure: vi.fn() };
});

const SAMPLE_CBZ = resolve(__dirname, '../../fixtures/reader/sample.cbz');
const HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const NAME = 'Test Series v01';
const FILE = 'Test Series v01.cbz';
const OTHER_HASH = 'ffffeeeeddddccccbbbbaaaa9999888877776666';

let h: SeedHandle;
let rt: FakeRtorrent;
let save: string;
let media: string;
let config: string;

beforeEach(async () => {
  media = mkdtempSync(join(tmpdir(), 'bk-rtflow-media-'));
  save = mkdtempSync(join(tmpdir(), 'bk-rtflow-save-'));
  config = mkdtempSync(join(tmpdir(), 'bk-rtflow-config-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = media;
  process.env.BOOKKEEPRR_CONFIG_DIR = config;
  h = await seedDb();
  rt = await startFakeRtorrent({ defaultDir: '/rtorrent/default', version: '0.9.8' });
  rt.catalog.set(HASH, { name: NAME, files: [{ path: FILE, size: 1000 }], isMultiFile: true });
  const cur = await torrentClientSetting.get();
  await torrentClientSetting.set({
    ...cur,
    kind: 'rtorrent',
    rtorrent: { url: rt.url, username: '', password: '' },
    downloadDir: '/data/torrents',
    pathMappings: [{ remote: '/data/torrents', local: save }],
  });
});

afterEach(async () => {
  await rt.close();
  h.cleanup();
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  for (const d of [media, save, config]) rmSync(d, { recursive: true, force: true });
});

const tick = () => qbtWatchDescriptor.handler({}, {} as never);

async function runHousekeeping(): Promise<HousekeepingResult> {
  const id = await enqueueJob('housekeeping', {});
  await runOnce(housekeepingDescriptor);
  return JSON.parse((await getJob(id))!.resultJson!) as HousekeepingResult;
}

describe('rTorrent end-to-end flow', () => {
  it('grabs, tracks, imports after the move and cleans up only its own files', async () => {
    const releaseId = await upsertReleaseByGuid({
      indexerId: h.indexerId,
      indexerGuid: 'g-rt-flow',
      seriesId: h.seriesId,
      title: NAME,
      link: `magnet:?xt=urn:btih:${HASH}&dn=${encodeURIComponent(NAME)}`,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 1000,
      publishedAt: new Date(),
      groupName: 'Group',
    });

    // Grab: rTorrent is told the label and the configured download dir.
    const grab = await grabRelease(releaseId);
    expect(grab.ok).toBe(true);
    if (!grab.ok) return;
    expect(grab.result.clientRef).toBe(HASH);
    const load = rt.calls.find((c) => c.method === 'load.start');
    expect(load?.params).toEqual([
      '',
      expect.stringContaining(HASH),
      'd.custom1.set="bookkeeprr-manga"',
      'd.directory.set="/data/torrents"',
    ]);
    const downloadId = grab.result.downloadId;
    const torrent = rt.torrents.get(HASH.toUpperCase())!;
    expect(torrent.label).toBe('bookkeeprr-manga');
    expect(torrent.parentDir).toBe('/data/torrents');
    expect((await getDownload(downloadId))!.client).toBe('rtorrent');

    // Downloading.
    rt.progress(HASH, 400);
    await tick();
    let d = await getDownload(downloadId);
    expect(d!.status).toBe('downloading');
    // The queued -> downloading transition tick; the next one records progress.
    await tick();
    d = await getDownload(downloadId);
    expect(d!.bytesDownloaded).toBe(400);

    // Paused through the client (d.stop): still downloading, never a stall.
    const client = (await getTorrentClient())!;
    await client.pause(HASH);
    expect(torrent.state).toBe(0);
    const [paused] = await client.listByHashes([HASH]);
    expect(paused!.status).toBe('paused');
    const r1 = await tick();
    expect(r1.errors).toEqual([]);
    d = await getDownload(downloadId);
    expect(d!.status).toBe('downloading');

    // Resumed (d.start) and progressing again.
    await client.resume(HASH);
    expect(torrent.state).toBe(1);
    rt.progress(HASH, 800);
    await tick();
    d = await getDownload(downloadId);
    expect(d!.status).toBe('downloading');
    expect(d!.bytesDownloaded).toBe(800);

    // Completed, but rTorrent is still moving the files: the import waits.
    rt.complete(HASH);
    const r2 = await tick();
    expect(r2.importsEnqueued).toBe(1);
    expect((await getDownload(downloadId))!.status).toBe('completed');
    expect(await runOnce(importDescriptor)).toBe('ran');
    d = await getDownload(downloadId);
    expect(d!.status).toBe('completed');
    expect(d!.error).toMatch(/^not-ready: files-not-ready:/);

    // rTorrent finishes moving the torrent to /data/torrents/manga/<name>.
    rt.moveTo(HASH, `/data/torrents/manga/${NAME}`);
    const movedDir = join(save, 'manga', NAME);
    mkdirSync(movedDir, { recursive: true });
    copyFileSync(SAMPLE_CBZ, join(movedDir, FILE));
    // An unrelated torrent sharing the parent folder, plus a stray file there.
    rt.seed({
      hash: OTHER_HASH,
      name: 'Other',
      label: 'bookkeeprr-manga',
      files: [{ path: 'o.cbz', size: 5 }],
      movedTo: '/data/torrents/manga/Other',
      isMultiFile: true,
      complete: true,
      completedBytes: 5,
      ratioMilli: 9000,
    });
    mkdirSync(join(save, 'manga', 'Other'), { recursive: true });
    writeFileSync(join(save, 'manga', 'Other', 'o.cbz'), 'other');
    writeFileSync(join(save, 'manga', 'stray.txt'), 'stray');

    const r3 = await tick();
    expect(r3.importsEnqueued).toBe(1);
    expect(await runOnce(importDescriptor)).toBe('ran');
    d = await getDownload(downloadId);
    expect(d!.status).toBe('imported');

    // The file landed in the library.
    const lib = await getDb()
      .select()
      .from(libraryFiles)
      .where(eq(libraryFiles.seriesId, h.seriesId));
    expect(lib).toHaveLength(1);
    expect(lib[0]!.path.startsWith(media)).toBe(true);
    expect(lib[0]!.path).toMatch(/v01.*\.cbz$/);
    expect(existsSync(lib[0]!.path)).toBe(true);

    // Cleanup after_ratio: below the ratio nothing happens.
    await torrentCleanupSetting.set({ mode: 'after_ratio', ratio: 2, deleteFiles: true });
    rt.setRatio(HASH, 1.5);
    let hk = await runHousekeeping();
    expect(hk.torrentsRemoved).toBe(0);
    expect(rt.torrents.has(HASH.toUpperCase())).toBe(true);

    // Past the ratio: the torrent is erased and only its files are deleted.
    rt.setRatio(HASH, 2.5);
    hk = await runHousekeeping();
    expect(hk.torrentsRemoved).toBe(1);
    expect(rt.torrents.has(HASH.toUpperCase())).toBe(false);
    expect(rt.calls.some((c) => c.method === 'd.erase' && c.params[0] === HASH.toUpperCase())).toBe(
      true,
    );
    expect(existsSync(movedDir)).toBe(false);
    // The other torrent (not bookkeeprr's download) and the stray file survive.
    expect(rt.torrents.has(OTHER_HASH.toUpperCase())).toBe(true);
    expect(existsSync(join(save, 'manga', 'Other', 'o.cbz'))).toBe(true);
    expect(existsSync(join(save, 'manga', 'stray.txt'))).toBe(true);
    // The library copy is untouched.
    expect(existsSync(lib[0]!.path)).toBe(true);
  });
});
