import { seriesMetaLine } from '@bookkeeprr/logic';
import type { SeriesRow } from '@/server/db/schema';
import type { AcquisitionCounts } from '@/server/db/series';

/**
 * What a library card counts as owned / total. Volumes, except for series
 * counted by chapter: chapter-granularity series with chapter figures, and
 * manga / comics whose only files are chapter files (no volume file at all).
 * Ebooks and audiobooks always count volumes.
 */
export function cardCounts(
  series: Pick<SeriesRow, 'contentType' | 'granularity' | 'ownedThroughChapter' | 'totalChapters'>,
  acq: AcquisitionCounts | undefined,
): { chapters: boolean; owned: number; total: number | null } {
  const ownedChapters = acq?.ownedChapters ?? 0;
  const chapterFiles =
    (series.contentType === 'manga' || series.contentType === 'comic') &&
    (acq?.owned ?? 0) === 0 &&
    ownedChapters > 0;
  // A chapter-granularity series with no chapter figures yet keeps counting
  // volumes (it would otherwise read as empty).
  const chapterFigures = Math.floor(series.ownedThroughChapter ?? 0) + ownedChapters > 0;
  if ((series.granularity === 'chapter' && chapterFigures) || chapterFiles) {
    return {
      chapters: true,
      owned: Math.max(Math.floor(series.ownedThroughChapter ?? 0), ownedChapters),
      total: series.totalChapters ?? null,
    };
  }
  return { chapters: false, owned: acq?.owned ?? 0, total: acq?.total ?? null };
}

/**
 * Per-content-type meta line for a library card or list row (count, status,
 * format, size). Thin adapter from a series row onto the shared formatter.
 */
export function cardMetaLine(
  series: SeriesRow,
  acq: AcquisitionCounts | undefined,
  format: string | null,
  size: number | null,
  /** `omitStatus` drops the status part where a separate column already shows it. */
  opts: { omitStatus?: boolean } = {},
): string {
  // Chapter-counted series track chapters on the row itself; the volume based
  // acquisition counts would print volume numbers as chapters.
  const c = cardCounts(series, acq);
  const chapters = c.chapters || series.granularity === 'chapter';
  return seriesMetaLine({
    contentType: series.contentType,
    granularity: chapters ? 'chapter' : series.granularity,
    owned: chapters
      ? Math.max(Math.floor(series.ownedThroughChapter ?? 0), acq?.ownedChapters ?? 0)
      : c.owned,
    total: chapters ? (series.totalChapters ?? null) : c.total,
    status: opts.omitStatus ? null : series.status,
    primaryFormat: format,
    sizeBytes: size,
  });
}
