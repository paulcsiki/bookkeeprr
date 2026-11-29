import { existsSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { withWriteLock } from '@/server/db/write-lock';
import { libraryFiles, volumes, chapters } from '@/server/db/schema';
import { getSeries } from '@/server/db/series';
import { groupPath } from '@/server/db/library-groups';
import { getAllNamingTemplates } from '@/server/db/settings/naming';
import { getRelease } from '@/server/db/releases';
import { render, type NamingContext } from '@/server/naming/engine';
import { buildNamingContext, seriesTargetDir, type NamingRelease } from './place';
import { moveFile, resolveDestination, type Comparison } from './fs-ops';
import { syncAfterLibraryChange } from '@/server/library-sync';
import { compareTracks, trackNumber } from '@/server/reader/track-order';

export type RerouteInput = {
  libraryFileId: number;
  targetSeriesId: number;
  volumeNumber: number | null;
  chapterNumber: string | null;
};

export type RerouteResult = {
  oldPath: string;
  newPath: string;
  libraryFileId: number;
};

export type RerouteErrorCode =
  | 'same-destination'
  | 'destination-exists'
  | 'unit-not-allowed'
  | 'source-missing'
  | 'file-not-found'
  | 'series-not-found';

/** A re-route refusal a client can branch on (the route maps `code` to a status). */
export class RerouteError extends Error {
  constructor(
    message: string,
    readonly code: RerouteErrorCode,
  ) {
    super(message);
    this.name = 'RerouteError';
  }
}

/** Is `path` a library file already tracked in the unit this move targets? */
async function isSiblingInTargetUnit(path: string, input: RerouteInput): Promise<boolean> {
  const rows = await getDb().select().from(libraryFiles).where(eq(libraryFiles.path, path));
  const occupant = rows[0];
  if (!occupant || occupant.seriesId !== input.targetSeriesId) return false;
  if (input.volumeNumber !== null) {
    if (occupant.volumeId === null) return false;
    const v = await getDb().select().from(volumes).where(eq(volumes.id, occupant.volumeId));
    return v[0]?.number === input.volumeNumber;
  }
  if (occupant.chapterId === null) return false;
  const c = await getDb().select().from(chapters).where(eq(chapters.id, occupant.chapterId));
  return c[0]?.numberText === input.chapterNumber;
}

const AUDIO_EXT = /\.(m4b|m4a|mp3|aac|flac|ogg)$/i;

/**
 * Track-numbered file name for a part of a multi-track audiobook, so the
 * players' natural order still plays the tracks in their original order.
 * Applied to every track, the first included. The number is the source name's
 * own track number; without one, the next free slot after the tracks already
 * in the target unit (plus the file's rank among the unmoved ones).
 */
async function trackedName(
  lf: { id: number; path: string; volumeId: number | null },
  input: RerouteInput,
  rendered: string,
): Promise<string> {
  const db = getDb();
  const siblings =
    lf.volumeId === null
      ? []
      : await db.select().from(libraryFiles).where(eq(libraryFiles.volumeId, lf.volumeId));
  const sourceTracks = siblings.filter((f) => AUDIO_EXT.test(f.path));
  const targetVol = await db
    .select({ id: volumes.id })
    .from(volumes)
    .where(
      and(eq(volumes.seriesId, input.targetSeriesId), eq(volumes.number, input.volumeNumber!)),
    );
  const targetTracks =
    targetVol[0] === undefined
      ? []
      : (
          await db.select().from(libraryFiles).where(eq(libraryFiles.volumeId, targetVol[0].id))
        ).filter((f) => AUDIO_EXT.test(f.path));
  // A lone file moving to an empty unit is a single-file book: leave its name.
  if (sourceTracks.length <= 1 && targetTracks.length === 0) return rendered;

  // Own track number is kept only when it is safe: every file already in the
  // target is numbered and none has this number, and the source numbers are
  // unique within one folder. Otherwise (several
  // discs sharing "01.mp3", or files already in the target) number by rank in
  // playback order (compareTracks on the SOURCE paths: disc folder, track,
  // natural) after the tracks already in the target. Rank is taken among the
  // source tracks still in place, so this assumes the files move in source
  // order (the re-route sheet lists them that way) and each move lands after
  // the previous one. An unnumbered existing file (e.g. "Title.mp3") is left
  // as is and counts as one track: compareTracks plays unnumbered names first.
  const numbers = sourceTracks.map((f) => trackNumber(f.path));
  const ownSafe =
    trackNumber(lf.path) !== null &&
    targetTracks.every((f) => {
      const t = trackNumber(f.path);
      return t !== null && t !== trackNumber(lf.path);
    }) &&
    numbers.every((x) => x !== null) &&
    new Set(numbers).size === numbers.length &&
    new Set(sourceTracks.map((f) => dirname(f.path))).size === 1;
  let n: number;
  // Already in the target unit (a re-run): keep its number so it is a no-op.
  const inTarget = targetVol[0] !== undefined && lf.volumeId === targetVol[0].id;
  if (inTarget && trackNumber(lf.path) !== null) {
    n = trackNumber(lf.path)!;
  } else if (ownSafe) {
    n = trackNumber(lf.path)!;
  } else {
    const rank = [...sourceTracks].sort(compareTracks).findIndex((f) => f.id === lf.id);
    const offset = Math.max(
      targetTracks.length,
      ...targetTracks.map((f) => trackNumber(f.path) ?? 0),
    );
    n = offset + Math.max(rank, 0) + 1;
  }
  const width = Math.max(2, String(Math.max(sourceTracks.length + targetTracks.length, n)).length);
  const ext = extname(rendered);
  return `${rendered.slice(0, rendered.length - ext.length)} - ${String(n).padStart(width, '0')}${ext}`;
}

export async function rerouteLibraryFile(input: RerouteInput): Promise<RerouteResult> {
  const lfRows = await getDb()
    .select()
    .from(libraryFiles)
    .where(eq(libraryFiles.id, input.libraryFileId));
  const lf = lfRows[0];
  if (!lf) throw new RerouteError('library file not found', 'file-not-found');

  const targetSeries = await getSeries(input.targetSeriesId);
  if (!targetSeries) throw new RerouteError('target series not found', 'series-not-found');

  if ((input.volumeNumber === null) === (input.chapterNumber === null)) {
    throw new Error('provide exactly one of volumeNumber or chapterNumber');
  }

  // Books and audiobooks have no chapters: a chapter target would invent a
  // chapter row no screen can show.
  if (
    input.chapterNumber !== null &&
    (targetSeries.contentType === 'ebook' || targetSeries.contentType === 'audiobook')
  ) {
    throw new RerouteError('this series has no chapters', 'unit-not-allowed');
  }

  const templates = await getAllNamingTemplates(targetSeries.contentType);
  const rawExt = extname(lf.path);
  const ext = (rawExt ? rawExt.replace(/^\./, '') : 'cbz').toLowerCase();
  const targetCtx: NamingContext['target'] =
    input.volumeNumber !== null
      ? { volume: input.volumeNumber }
      : { chapter: input.chapterNumber ?? undefined };

  const seriesGroupPath = targetSeries.groupId != null ? await groupPath(targetSeries.groupId) : [];
  // Same naming as import and rename: the file's source release supplies
  // {group}, and the volume subfolder template applies.
  const source = lf.sourceReleaseId !== null ? await getRelease(lf.sourceReleaseId) : null;
  const release: NamingRelease = source
    ? { groupName: source.groupName, language: source.language }
    : null;
  const ctx = buildNamingContext(targetSeries, seriesGroupPath, release, targetCtx, ext);
  const dir = await seriesTargetDir(targetSeries, seriesGroupPath, templates, release, targetCtx);
  let fileRendered =
    input.volumeNumber !== null ? render(templates.volume, ctx) : render(templates.chapter, ctx);
  if (
    targetSeries.contentType === 'audiobook' &&
    input.volumeNumber !== null &&
    AUDIO_EXT.test(lf.path)
  ) {
    fileRendered = await trackedName(lf, input, fileRendered);
  }

  // The tracked file must still be on disk: a missing source would otherwise
  // fail mid-move after rows were created.
  if (!existsSync(lf.path)) {
    throw new RerouteError('the file is missing on disk', 'source-missing');
  }

  // Several files of one unit (audiobook tracks, two PDFs of a volume) render
  // to the same name. A name held by a different file is suffixed the way the
  // importer does ("Title (1).ext"); the file's own current path ends the
  // search, so re-running a half-finished move is a no-op for moved files.
  const desiredPath = join(dir, fileRendered);
  const srcIno = statSync(lf.path).ino;
  const compare = async (candidate: string): Promise<Comparison> => {
    if (candidate === lf.path) return 'identical';
    if (!existsSync(candidate)) return 'none';
    return statSync(candidate).ino === srcIno ? 'identical' : 'different';
  };
  // Only a sibling (a file already tracked in this same target unit) may be
  // suffixed around; a different file at the spot is still a refusal.
  if (desiredPath !== lf.path && existsSync(desiredPath) && statSync(desiredPath).ino !== srcIno) {
    if (!(await isSiblingInTargetUnit(desiredPath, input))) {
      throw new RerouteError('destination exists', 'destination-exists');
    }
  }
  let newPath: string;
  try {
    const resolved = await resolveDestination(desiredPath, compare);
    newPath = resolved.path;
  } catch {
    throw new RerouteError('destination exists', 'destination-exists');
  }
  if (newPath === lf.path) {
    throw new RerouteError('destination is the same as source', 'same-destination');
  }

  await mkdir(dirname(newPath), { recursive: true });
  await moveFile(lf.path, newPath);

  // The target row is created only after the file moved, so a failed move
  // leaves no empty volume or chapter behind. A failed database step puts the
  // file back.
  let targetVolumeId: number | null = null;
  let targetChapterId: number | null = null;
  try {
    if (input.volumeNumber !== null) {
      const want = input.volumeNumber;
      const existing = await getDb()
        .select()
        .from(volumes)
        .where(eq(volumes.seriesId, input.targetSeriesId));
      const exact = existing.find((v) => v.number === want);
      if (exact) {
        targetVolumeId = exact.id;
      } else {
        const inserted = await withWriteLock(async () =>
          getDb()
            .insert(volumes)
            .values({ seriesId: input.targetSeriesId, number: want })
            .returning({ id: volumes.id }),
        );
        targetVolumeId = inserted[0]!.id;
      }
    } else if (input.chapterNumber !== null) {
      const want = input.chapterNumber;
      const wantSort = Number(want);
      const existing = await getDb()
        .select()
        .from(chapters)
        .where(eq(chapters.seriesId, input.targetSeriesId));
      const exact = existing.find((c) => c.numberText === want);
      if (exact) {
        targetChapterId = exact.id;
      } else {
        const inserted = await withWriteLock(async () =>
          getDb()
            .insert(chapters)
            .values({
              seriesId: input.targetSeriesId,
              numberText: want,
              numberSort: Number.isFinite(wantSort) ? wantSort : 0,
            })
            .returning({ id: chapters.id }),
        );
        targetChapterId = inserted[0]!.id;
      }
    }

    await withWriteLock(async () => {
      await getDb()
        .update(libraryFiles)
        .set({
          seriesId: input.targetSeriesId,
          volumeId: targetVolumeId,
          chapterId: targetChapterId,
          path: newPath,
        })
        .where(eq(libraryFiles.id, input.libraryFileId));
    });
  } catch (err) {
    await moveFile(newPath, lf.path).catch(() => undefined);
    throw err;
  }

  await syncAfterLibraryChange([lf.seriesId, input.targetSeriesId]);
  return {
    oldPath: lf.path,
    newPath,
    libraryFileId: input.libraryFileId,
  };
}
