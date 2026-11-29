import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid, getRelease } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { importDownload } from '@/server/importer';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import { sevenZipBin } from '@/server/reader/formats/archive';
import { __resetSevenZipProbeForTest } from '@/server/importer/health-check';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';

const FIXTURES = resolve(__dirname, '../../fixtures/reader');
const SAMPLE_CBZ = join(FIXTURES, 'sample.cbz'); // valid: 3 png + 1 txt

function sevenZipAvailable(): boolean {
  try {
    execFileSync(sevenZipBin(), ['i'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

let h: SeedHandle;
let mediaPath: string;
let savePath: string;
let workDir: string;

function mockQbtPresent(hash: string, fileName: string, size: number): void {
  const torrent = {
    hash,
    name: fileName,
    state: 'uploading',
    progress: 1,
    category: 'bookkeeprr-manga',
    tags: '',
    save_path: savePath,
    size,
    completed: size,
    ratio: 0,
    seeding_time: 0,
  };
  const file = { name: fileName, size, progress: 1 };
  __setQbtFetcherForTests(async (url) => {
    if (url.endsWith('/api/v2/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { 'set-cookie': 'SID=abc' },
        text: async () => 'Ok.',
      };
    }
    if (url.includes('/torrents/info')) {
      return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify([torrent]) };
    }
    if (url.includes('/torrents/files')) {
      return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify([file]) };
    }
    throw new Error(`unexpected ${url}`);
  });
}

async function seedDownload(guid: string, hash: string) {
  const releaseId = await upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: guid,
    seriesId: h.seriesId,
    title: 't',
    link: `magnet:?xt=urn:btih:${guid}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
    groupName: 'Group',
  });
  const downloadId = await insertDownload({
    releaseId,
    client: 'qbittorrent',
    clientRef: hash,
    status: 'importing',
  });
  return { releaseId, downloadId };
}

function unpackDirs(): string[] {
  return readdirSync(tmpdir()).filter((n) => n.startsWith('bookkeeprr-unpack-'));
}

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  mediaPath = mkdtempSync(join(tmpdir(), 'bk-media-'));
  savePath = mkdtempSync(join(tmpdir(), 'bk-save-'));
  workDir = mkdtempSync(join(tmpdir(), 'bk-work-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = mediaPath;
  await qbtConnectionSetting.set({
    host: 'x',
    port: 1,
    username: 'u',
    password: 'p',
    useHttps: false,
  });
  __resetQbtForTests();
  __resetSevenZipProbeForTest();
});

afterEach(() => {
  rmSync(mediaPath, { recursive: true, force: true });
  rmSync(savePath, { recursive: true, force: true });
  rmSync(workDir, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  __resetQbtForTests();
  h.cleanup();
});

describe('importDownload - outer archives', () => {
  it.skipIf(!sevenZipAvailable())(
    'imports the comic archives packed inside an outer .7z and removes the temp dir',
    async () => {
      const inner = join(workDir, 'Test Series v01.cbz');
      copyFileSync(SAMPLE_CBZ, inner);
      const packName = 'Test Series pack.7z';
      execFileSync(sevenZipBin(), ['a', join(savePath, packName), inner], { stdio: 'ignore' });
      const before = new Set(unpackDirs());

      const { releaseId, downloadId } = await seedDownload('g-pack', 'packhash');
      mockQbtPresent('packhash', packName, statSync(join(savePath, packName)).size);

      const result = await importDownload(downloadId);

      expect(result.failed).toEqual([]);
      expect(result.imported).toHaveLength(1);
      expect(existsSync(result.imported[0]!.path)).toBe(true);
      const rel = await getRelease(releaseId);
      expect(rel?.rejectedAt).toBeNull();
      expect(unpackDirs().filter((d) => !before.has(d))).toEqual([]);
    },
  );

  it.skipIf(!sevenZipAvailable())(
    'keeps a .zip of images as a comic archive instead of unpacking it',
    async () => {
      const zipName = 'Test Series v01.zip';
      copyFileSync(SAMPLE_CBZ, join(savePath, zipName));
      const before = new Set(unpackDirs());

      const { downloadId } = await seedDownload('g-zip', 'ziphash');
      mockQbtPresent('ziphash', zipName, statSync(join(savePath, zipName)).size);

      const result = await importDownload(downloadId);

      expect(result.imported).toHaveLength(1);
      expect(result.imported[0]!.path.endsWith('.zip')).toBe(true);
      const files = await listLibraryFilesBySeries(h.seriesId);
      expect(files).toHaveLength(1);
      expect(unpackDirs().filter((d) => !before.has(d))).toEqual([]);
    },
  );
});
