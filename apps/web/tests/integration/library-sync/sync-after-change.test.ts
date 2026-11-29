import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { audiobookshelfSetting } from '@/server/db/settings/audiobookshelf';
import {
  __setAudiobookshelfFetcherForTests,
  __resetAudiobookshelfForTests,
} from '@/server/library-sync/audiobookshelf';
import { insertSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertLibraryFile } from '@/server/db/library-files';
import { adoptImportRows } from '@/server/importer/adopt';
import { applyRenamePlan } from '@/server/importer/rename';
import { rerouteLibraryFile } from '@/server/importer/reroute';

let h: SeedHandle;
let media: string;
let scans: string[];

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  media = mkdtempSync(join(tmpdir(), 'bk-sync-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = media;
  scans = [];
  await audiobookshelfSetting.set({
    baseUrl: 'http://abs',
    apiToken: 'tok',
    libraryId: 'lib',
    contentTypes: ['audiobook', 'manga'],
    enabled: true,
  });
  __setAudiobookshelfFetcherForTests(async (url) => {
    scans.push(url);
    return { ok: true, status: 200, text: async () => '' };
  });
});

afterEach(() => {
  __resetAudiobookshelfForTests();
  rmSync(media, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  h.cleanup();
});

async function mangaSeries(title: string): Promise<number> {
  return insertSeries({
    contentType: 'manga',
    titleEnglish: title,
    status: 'releasing',
    rootPath: join(media, 'comics', title),
    qualityProfileId: h.qpId,
  });
}

describe('library sync after library changes', () => {
  it('fires after files are adopted from the library import', async () => {
    const sid = await mangaSeries('Adopted');
    await insertVolume({ seriesId: sid, number: 1 });
    const dir = join(media, 'comics', 'Adopted');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'v02.cbz'), 'x');
    await adoptImportRows([
      {
        item: {
          path: dir,
          detectedTitle: 'Adopted',
          contentType: 'manga',
          files: [join(dir, 'v02.cbz')],
          sizeBytes: 1,
        },
        match: null,
        existingSeries: { seriesId: sid, title: 'Adopted', contentType: 'manga', volume: 1 },
        monitor: true,
        qualityProfileId: h.qpId,
      },
    ]);
    expect(scans).toEqual(['http://abs/api/libraries/lib/scan']);
  });

  it('fires after a rename moves files, and not when nothing moved', async () => {
    const sid = await mangaSeries('Renamed');
    const volumeId = await insertVolume({ seriesId: sid, number: 1 });
    const dir = join(media, 'comics', 'Renamed');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'wrong.cbz'), 'x');
    await insertLibraryFile({ seriesId: sid, volumeId, path: join(dir, 'wrong.cbz'), sizeBytes: 1 });

    await applyRenamePlan(sid);
    expect(scans).toHaveLength(1);
    await applyRenamePlan(sid);
    expect(scans).toHaveLength(1);
  });

  it('fires after a re-route', async () => {
    const sid = await mangaSeries('Target');
    const dir = join(media, 'comics', 'Loose');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'x.cbz'), 'x');
    const id = await insertLibraryFile({ seriesId: sid, path: join(dir, 'x.cbz'), sizeBytes: 1 });
    await rerouteLibraryFile({
      libraryFileId: id,
      targetSeriesId: sid,
      volumeNumber: 2,
      chapterNumber: null,
    });
    expect(scans).toHaveLength(1);
  });
});
