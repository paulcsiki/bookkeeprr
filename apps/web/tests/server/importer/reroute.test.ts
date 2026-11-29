import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm, access, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertSeries } from '@/server/db/series';
import { createGroup } from '@/server/db/library-groups';
import { rerouteLibraryFile } from '@/server/importer/reroute';
import { getDb } from '@/server/db/client';
import { libraryFiles, volumes } from '@/server/db/schema';
import { eq } from 'drizzle-orm';

let h: SeedHandle;
let tempRoot: string;
let originalMediaRoot: string | undefined;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  tempRoot = await mkdtemp(join(tmpdir(), 'm14-reroute-'));
  originalMediaRoot = process.env.BOOKKEEPRR_MEDIA_ROOT;
  process.env.BOOKKEEPRR_MEDIA_ROOT = tempRoot;
});
afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
  if (originalMediaRoot === undefined) delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  else process.env.BOOKKEEPRR_MEDIA_ROOT = originalMediaRoot;
  h.cleanup();
});

describe('rerouteLibraryFile', () => {
  it('moves a file from series A to series B with new volume number', async () => {
    const sidA = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Source',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Source'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Destination',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Destination'),
      qualityProfileId: h.qpId,
    });

    const srcPath = join(tempRoot, 'comics', 'Source', 'Source - v01.cbz');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(tempRoot, 'comics', 'Source'), { recursive: true });
    await writeFile(srcPath, Buffer.from('x'.repeat(100)));
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({
        seriesId: sidA,
        volumeId: vol!.id,
        chapterId: null,
        path: srcPath,
        sizeBytes: 100,
        hashSha1: null,
        sourceReleaseId: null,
      })
      .returning({ id: libraryFiles.id });

    const result = await rerouteLibraryFile({
      libraryFileId: lf!.id,
      targetSeriesId: sidB,
      volumeNumber: 5,
      chapterNumber: null,
    });

    expect(result.libraryFileId).toBe(lf!.id);
    expect(result.oldPath).toBe(srcPath);
    expect(result.newPath).toContain('Destination');
    expect(result.newPath).toContain('v05');

    await expect(access(srcPath)).rejects.toThrow();
    const s = await stat(result.newPath);
    expect(s.size).toBe(100);

    const updated = await getDb().select().from(libraryFiles).where(eq(libraryFiles.id, lf!.id));
    expect(updated[0]?.seriesId).toBe(sidB);
    expect(updated[0]?.path).toBe(result.newPath);
  });

  it('routes into the group-path dir when the target series is grouped', async () => {
    const eng = await createGroup('Engineering', null);
    const arch = await createGroup('Architecture', eng.id);
    const sidA = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Source',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Source'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Destination',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Destination'),
      qualityProfileId: h.qpId,
      groupId: arch.id,
    });

    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(tempRoot, 'comics', 'Source'), { recursive: true });
    const srcPath = join(tempRoot, 'comics', 'Source', 'Source - v01.cbz');
    await writeFile(srcPath, Buffer.from('x'));
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({
        seriesId: sidA,
        volumeId: vol!.id,
        chapterId: null,
        path: srcPath,
        sizeBytes: 1,
        hashSha1: null,
        sourceReleaseId: null,
      })
      .returning({ id: libraryFiles.id });

    const result = await rerouteLibraryFile({
      libraryFileId: lf!.id,
      targetSeriesId: sidB,
      volumeNumber: 5,
      chapterNumber: null,
    });

    // Default manga series_folder '{group_path}/{series_title}' → nested group dirs.
    expect(result.newPath).toBe(
      join(
        tempRoot,
        'comics',
        'Engineering',
        'Architecture',
        'Destination',
        'Destination - v05.cbz',
      ),
    );
    const s = await stat(result.newPath);
    expect(s.size).toBe(1);
  });

  it('throws on destination collision', async () => {
    const sidA = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Source',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Source'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Destination',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Destination'),
      qualityProfileId: h.qpId,
    });

    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(tempRoot, 'comics', 'Source'), { recursive: true });
    const srcPath = join(tempRoot, 'comics', 'Source', 'Source - v01.cbz');
    await writeFile(srcPath, Buffer.from('x'));

    const destDir = join(tempRoot, 'comics', 'Destination');
    await mkdir(destDir, { recursive: true });
    // Default manga volume template: '{series_title} - v{volume:00} [{group}].{ext}'
    // With no group, renders to 'Destination - v05.cbz'.
    const destExisting = join(destDir, 'Destination - v05.cbz');
    await writeFile(destExisting, Buffer.from('existing'));

    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({
        seriesId: sidA,
        volumeId: vol!.id,
        chapterId: null,
        path: srcPath,
        sizeBytes: 1,
        hashSha1: null,
        sourceReleaseId: null,
      })
      .returning({ id: libraryFiles.id });

    await expect(
      rerouteLibraryFile({
        libraryFileId: lf!.id,
        targetSeriesId: sidB,
        volumeNumber: 5,
        chapterNumber: null,
      }),
    ).rejects.toThrow(/destination exists/i);
  });

  it('throws "not found" when libraryFileId does not exist', async () => {
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'X',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'X'),
      qualityProfileId: h.qpId,
    });
    await expect(
      rerouteLibraryFile({
        libraryFileId: 99999,
        targetSeriesId: sidB,
        volumeNumber: 1,
        chapterNumber: null,
      }),
    ).rejects.toThrow(/library file not found/i);
  });

  it('places the file under the volume subfolder template, so a later rename has nothing to do', async () => {
    const { setAllNamingTemplates } = await import('@/server/db/settings/naming');
    await setAllNamingTemplates('manga', { volume_subfolder: 'Volume {volume:00}' });
    const sid = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Sub Target',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'Sub Target'),
      qualityProfileId: h.qpId,
    });
    const { mkdir } = await import('node:fs/promises');
    const srcDir = join(tempRoot, 'comics', 'Loose');
    await mkdir(srcDir, { recursive: true });
    const srcPath = join(srcDir, 'loose.cbz');
    await writeFile(srcPath, Buffer.from('x'));
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({ seriesId: sid, path: srcPath, sizeBytes: 1 })
      .returning({ id: libraryFiles.id });

    const result = await rerouteLibraryFile({
      libraryFileId: lf!.id,
      targetSeriesId: sid,
      volumeNumber: 3,
      chapterNumber: null,
    });
    expect(result.newPath).toBe(
      join(tempRoot, 'comics', 'Sub Target', 'Volume 03', 'Sub Target - v03.cbz'),
    );
    const { computeRenamePlan } = await import('@/server/importer/rename');
    expect((await computeRenamePlan(sid)).files).toEqual([]);
  });

  it('keeps several tracks of one audiobook part apart instead of colliding', async () => {
    const { mkdir } = await import('node:fs/promises');
    const sidA = await insertSeries({
      contentType: 'audiobook',
      titleEnglish: 'Tracks Src',
      status: 'releasing',
      rootPath: join(tempRoot, 'audiobooks', 'Src'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'audiobook',
      titleEnglish: 'Tracks Dest',
      status: 'releasing',
      rootPath: join(tempRoot, 'audiobooks', 'Dest'),
      qualityProfileId: h.qpId,
    });
    await mkdir(join(tempRoot, 'audiobooks', 'Src'), { recursive: true });
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const ids: number[] = [];
    for (const n of ['01', '02', '03']) {
      const p = join(tempRoot, 'audiobooks', 'Src', `${n}.mp3`);
      await writeFile(p, Buffer.from('track-' + n));
      const [lf] = await getDb()
        .insert(libraryFiles)
        .values({
          seriesId: sidA,
          volumeId: vol!.id,
          chapterId: null,
          path: p,
          sizeBytes: 8,
          hashSha1: null,
          sourceReleaseId: null,
        })
        .returning({ id: libraryFiles.id });
      ids.push(lf!.id);
    }
    const input = (id: number) => ({
      libraryFileId: id,
      targetSeriesId: sidB,
      volumeNumber: 4,
      chapterNumber: null,
    });
    const paths: string[] = [];
    for (const id of ids) paths.push((await rerouteLibraryFile(input(id))).newPath);
    expect(new Set(paths).size).toBe(3);
    for (const p of paths) await access(p);
    // Running the unit again leaves every file where it is.
    for (const id of ids) {
      await expect(rerouteLibraryFile(input(id))).rejects.toMatchObject({
        code: 'same-destination',
      });
    }
  });

  it('keeps multi-track audiobook playback order after the move, whatever order files move in', async () => {
    const { mkdir } = await import('node:fs/promises');
    const sidA = await insertSeries({
      contentType: 'audiobook',
      titleEnglish: 'Order Src',
      status: 'releasing',
      rootPath: join(tempRoot, 'audiobooks', 'OSrc'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'audiobook',
      titleEnglish: 'Order Dest',
      status: 'releasing',
      rootPath: join(tempRoot, 'audiobooks', 'ODest'),
      qualityProfileId: h.qpId,
    });
    await mkdir(join(tempRoot, 'audiobooks', 'OSrc'), { recursive: true });
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const byName = new Map<string, number>();
    for (const n of ['01', '02', '03', '10']) {
      const p = join(tempRoot, 'audiobooks', 'OSrc', `${n}.mp3`);
      await writeFile(p, Buffer.from('track-' + n));
      const [lf] = await getDb()
        .insert(libraryFiles)
        .values({ seriesId: sidA, volumeId: vol!.id, chapterId: null, path: p, sizeBytes: 8 })
        .returning({ id: libraryFiles.id });
      byName.set(n, lf!.id);
    }
    const moved = new Map<string, string>();
    for (const n of ['03', '10', '01', '02']) {
      const r = await rerouteLibraryFile({
        libraryFileId: byName.get(n)!,
        targetSeriesId: sidB,
        volumeNumber: 1,
        chapterNumber: null,
      });
      moved.set(n, r.newPath);
    }
    const natural = [...moved.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }))
      .map(([n]) => n);
    expect(natural).toEqual(['01', '02', '03', '10']);
    // Every track carries its number, the first one included.
    expect(moved.get('01')).toMatch(/ - 01\.mp3$/);
    expect(moved.get('10')).toMatch(/ - 10\.mp3$/);
  });

  async function audioFixture(
    tag: string,
    srcFiles: string[],
    destFiles: string[] = [],
  ): Promise<{ ids: Map<string, number>; sidB: number; destVol: number | null }> {
    const { mkdir } = await import('node:fs/promises');
    const { dirname } = await import('node:path');
    const mk = (title: string) =>
      insertSeries({
        contentType: 'audiobook',
        titleEnglish: title,
        status: 'releasing',
        rootPath: join(tempRoot, 'audiobooks', title),
        qualityProfileId: h.qpId,
      });
    const sidA = await mk(`${tag} Src`);
    const sidB = await mk(`${tag} Dest`);
    const add = async (sid: number, volId: number, p: string) => {
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, Buffer.from(p));
      const [lf] = await getDb()
        .insert(libraryFiles)
        .values({ seriesId: sid, volumeId: volId, chapterId: null, path: p, sizeBytes: 8 })
        .returning({ id: libraryFiles.id });
      return lf!.id;
    };
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const ids = new Map<string, number>();
    for (const f of srcFiles) {
      ids.set(f, await add(sidA, vol!.id, join(tempRoot, 'audiobooks', `${tag} Src`, f)));
    }
    let destVol: number | null = null;
    if (destFiles.length > 0) {
      const [dv] = await getDb()
        .insert(volumes)
        .values({ seriesId: sidB, number: 1 })
        .returning({ id: volumes.id });
      destVol = dv!.id;
      for (const f of destFiles)
        await add(sidB, destVol, join(tempRoot, 'audiobooks', `${tag} Dest`, f));
    }
    return { ids, sidB, destVol };
  }

  it('numbers multi-disc tracks by rank so the discs play in order (WL5-1)', async () => {
    const files = ['CD1/01.mp3', 'CD1/02.mp3', 'CD2/01.mp3', 'CD2/02.mp3'];
    const { ids, sidB } = await audioFixture('Disc', files);
    const out: string[] = [];
    for (const f of files) {
      const r = await rerouteLibraryFile({
        libraryFileId: ids.get(f)!,
        targetSeriesId: sidB,
        volumeNumber: 1,
        chapterNumber: null,
      });
      out.push(r.newPath);
    }
    expect(out.map((p) => p.replace(/^.*( - \d+\.mp3)$/, '$1'))).toEqual([
      ' - 01.mp3',
      ' - 02.mp3',
      ' - 03.mp3',
      ' - 04.mp3',
    ]);
    expect(out.some((p) => p.includes('(1)'))).toBe(false);
  });

  it('plays moved tracks after an unnumbered file already in the unit (WL5-2)', async () => {
    const { compareTracks } = await import('@/server/reader/track-order');
    const { ids, sidB, destVol } = await audioFixture('Exist', ['01.mp3', '02.mp3'], ['Title.mp3']);
    for (const f of ['01.mp3', '02.mp3']) {
      await rerouteLibraryFile({
        libraryFileId: ids.get(f)!,
        targetSeriesId: sidB,
        volumeNumber: 1,
        chapterNumber: null,
      });
    }
    const rows = await getDb()
      .select()
      .from(libraryFiles)
      .where(eq(libraryFiles.volumeId, destVol!));
    const sorted = rows.sort(compareTracks).map((r) => r.path.replace(/^.*\//, ''));
    expect(sorted[0]).toBe('Title.mp3');
    expect(sorted[1]).toMatch(/ - 02\.mp3$/);
    expect(sorted[2]).toMatch(/ - 03\.mp3$/);
  });

  it('answers source-missing and creates no volume row when the file is gone', async () => {
    const sidA = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Gone Src',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'GoneSrc'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Gone Dest',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'GoneDest'),
      qualityProfileId: h.qpId,
    });
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({
        seriesId: sidA,
        volumeId: null,
        chapterId: null,
        path: join(tempRoot, 'comics', 'GoneSrc', 'missing.cbz'),
        sizeBytes: 1,
        hashSha1: null,
        sourceReleaseId: null,
      })
      .returning({ id: libraryFiles.id });
    await expect(
      rerouteLibraryFile({
        libraryFileId: lf!.id,
        targetSeriesId: sidB,
        volumeNumber: 7,
        chapterNumber: null,
      }),
    ).rejects.toMatchObject({ code: 'source-missing' });
    const rows = await getDb().select().from(volumes).where(eq(volumes.seriesId, sidB));
    expect(rows).toEqual([]);
  });
});
