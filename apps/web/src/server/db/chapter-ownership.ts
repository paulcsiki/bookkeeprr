import { and, eq, lte } from 'drizzle-orm';
import { getDb } from './client';
import { chapters, libraryFiles } from './schema';

/**
 * Chapter numbers (`chapters.number_sort`) a chapter-granularity series owns:
 * every chapter with a library file, plus every known chapter numbered at or
 * below `ownedThroughChapter` (chapters covered by volume files kept when an
 * unmapped volume series was switched to chapters). The single source of
 * chapter ownership for auto-grab, missing-search, redundancy cancelling,
 * replay and the release views.
 */
export async function ownedChapterNumbers(series: {
  id: number;
  ownedThroughChapter: number | null;
}): Promise<Set<number>> {
  const db = getDb();
  const owned = new Set<number>();
  const fileRows = await db
    .select({ numberSort: chapters.numberSort })
    .from(libraryFiles)
    .innerJoin(chapters, eq(libraryFiles.chapterId, chapters.id))
    .where(eq(libraryFiles.seriesId, series.id));
  for (const r of fileRows) owned.add(r.numberSort);

  if (series.ownedThroughChapter != null) {
    const floorRows = await db
      .select({ numberSort: chapters.numberSort })
      .from(chapters)
      .where(
        and(eq(chapters.seriesId, series.id), lte(chapters.numberSort, series.ownedThroughChapter)),
      );
    for (const r of floorRows) owned.add(r.numberSort);
  }
  return owned;
}
