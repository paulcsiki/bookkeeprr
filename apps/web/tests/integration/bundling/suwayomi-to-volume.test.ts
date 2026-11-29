import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { downloads, libraryFiles, volumes } from '@/server/db/schema';
import { insertSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertChapter } from '@/server/db/chapters';
import { insertRelease } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { __setDownloadClientForTests, type DownloadClient } from '@/server/download-clients';
import { suwayomiClient } from '@/server/download-clients/suwayomi';
import { importDownload } from '@/server/importer';
import { importDescriptor } from '@/server/jobs/kinds/import';
import { volumeBundleDescriptor } from '@/server/jobs/kinds/volume-bundle';
import { runUntilIdle } from '@/server/jobs/runner';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { listImageEntries, readArchiveEntry } from '@/server/reader/formats/archive';

const BIN = process.env.BOOKKEEPRR_7Z_BIN ?? '7z';
function hasBinary(bin: string): boolean {
  try {
    execFileSync(bin, ['i'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const HAVE_7Z = hasBinary(BIN);
if (!HAVE_7Z) {
  console.warn(
    `[suwayomi-to-volume] '${BIN}' not found: these tests are skipped. ` +
      'Set BOOKKEEPRR_7Z_BIN to a 7-Zip binary to run them.',
  );
}

let h: SeedHandle;
let mediaDir: string;
let dlDir: string;
let srcDir: string;
let seriesId: number;
let vol3: number;
const chapterIds = new Map<number, number>();

/** Suwayomi payload stand-in: a freshly built `<series> - Ch. <n>.cbz` per download. */
const payloads = new Map<string, number>(); // clientRef -> chapter number
const fakeSuwayomi: DownloadClient = {
  ...suwayomiClient,
  async fetchPayload(d) {
    const num = payloads.get(d.clientRef)!;
    const staging = mkdtempSync(join(dlDir, 'stage-'));
    const pages = join(staging, 'pages');
    mkdirSync(pages);
    const names = ['0001.png', '0002.png'];
    names.forEach((n, i) => writeFileSync(join(pages, n), `ch${num}-p${i + 1}`));
    const name = `Vol Series - Ch. ${num}.cbz`;
    execFileSync(BIN, ['a', '-tzip', '-y', join(staging, name), ...names], {
      cwd: pages,
      stdio: 'ignore',
    });
    rmSync(pages, { recursive: true, force: true });
    return {
      kind: 'ready',
      rootDir: staging,
      files: [{ name, size: statSync(join(staging, name)).size }],
      cleanup: async () => rmSync(staging, { recursive: true, force: true }),
    };
  },
};

async function suwayomiDownload(num: number): Promise<number> {
  const releaseId = await insertRelease({
    indexerId: h.indexerId,
    indexerGuid: `suwayomi-${num}`,
    seriesId,
    title: `Vol Series - Ch. ${num}`,
    link: `suwayomi:7:${100 + num}`,
    targetKind: 'chapter',
    targetLow: num,
    targetHigh: num,
    groupName: null,
    language: 'en',
    sizeBytes: 1,
    seeders: 0,
    leechers: 0,
    publishedAt: new Date(),
    score: 0.5,
  });
  const clientRef = `7:${100 + num}`;
  payloads.set(clientRef, num);
  return insertDownload({ releaseId, client: 'suwayomi', clientRef, status: 'completed' });
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  mediaDir = mkdtempSync(join(tmpdir(), 'bk-s2v-media-'));
  dlDir = mkdtempSync(join(tmpdir(), 'bk-s2v-dl-'));
  srcDir = mkdtempSync(join(tmpdir(), 'bk-s2v-src-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = mediaDir;
  process.env.BOOKKEEPRR_DOWNLOADS_ROOT = dlDir;
  __setDownloadClientForTests('suwayomi', fakeSuwayomi);
  // Bundling only runs while Suwayomi is configured.
  await suwayomiSetting.set({
    ...(await suwayomiSetting.get()),
    enabled: true,
    baseUrl: 'http://suwayomi.test',
  });
  payloads.clear();
  chapterIds.clear();
  seriesId = await insertSeries({
    contentType: 'manga',
    anilistId: null,
    status: 'releasing',
    rootPath: join(mediaDir, 'comics', 'Vol Series'),
    qualityProfileId: h.qpId,
    titleEnglish: 'Vol Series',
    granularity: 'volume',
  });
  vol3 = await insertVolume({ seriesId, number: 3 });
  for (const n of [21, 22, 23]) {
    chapterIds.set(
      n,
      await insertChapter({ seriesId, volumeId: vol3, numberText: String(n), numberSort: n }),
    );
  }
});

afterEach(() => {
  __setDownloadClientForTests('suwayomi', null);
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  delete process.env.BOOKKEEPRR_DOWNLOADS_ROOT;
  rmSync(mediaDir, { recursive: true, force: true });
  rmSync(dlDir, { recursive: true, force: true });
  rmSync(srcDir, { recursive: true, force: true });
  h.cleanup();
});

describe.skipIf(!HAVE_7Z)('Suwayomi chapters into a volume series', () => {
  it('a chapter release imports as a chapter file and creates no volume row', async () => {
    const downloadId = await suwayomiDownload(22);
    const result = await importDownload(downloadId);
    expect(result.imported).toEqual([
      expect.objectContaining({ targetKind: 'chapter', targetNumber: 22 }),
    ]);
    const rows = await getDb()
      .select()
      .from(libraryFiles)
      .where(eq(libraryFiles.seriesId, seriesId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.chapterId).toBe(chapterIds.get(22));
    expect(rows[0]!.volumeId).toBeNull();
    // Only the pre-seeded volume 3: no bogus volume 22.
    const vols = await getDb().select().from(volumes).where(eq(volumes.seriesId, seriesId));
    expect(vols.map((v) => v.number)).toEqual([3]);
  });

  it('import three chapters, then volume_bundle packs volume 3', async () => {
    let jobId = 1;
    for (const n of [21, 22, 23]) {
      const downloadId = await suwayomiDownload(n);
      const res = await importDescriptor.handler({ downloadId }, jobId++);
      expect(res.imported).toHaveLength(1);
    }
    const dls = await getDb().select().from(downloads);
    expect(dls.every((d) => d.status === 'imported')).toBe(true);

    // The import job enqueued (deduped) volume_bundle; drain it.
    expect(await runUntilIdle(volumeBundleDescriptor)).toBe(1);

    const rows = await getDb()
      .select()
      .from(libraryFiles)
      .where(eq(libraryFiles.seriesId, seriesId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.volumeId).toBe(vol3);
    expect(rows[0]!.chapterId).toBeNull();
    expect(existsSync(rows[0]!.path)).toBe(true);
    const entries = await listImageEntries(rows[0]!.path);
    const contents: string[] = [];
    for (const e of entries) {
      contents.push((await readArchiveEntry(rows[0]!.path, e)).buffer.toString('utf8'));
    }
    expect(contents).toEqual(['ch21-p1', 'ch21-p2', 'ch22-p1', 'ch22-p2', 'ch23-p1', 'ch23-p2']);
  });
});
