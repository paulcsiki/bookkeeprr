import type { ContentType, SeriesSummary, Volume } from '@/api/schemas';
import { seriesMetaLine as logicMetaLine, toContentTypeKey } from '@bookkeeprr/logic';
import type { StatusKind } from '@/components/StatusDot';

export const TYPE_LABEL: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  novel: 'Light Novel',
  ebook: 'eBook',
  audio: 'Audiobook',
};

// Publication status drives the grid-card dot and the legend: releasing is ok,
// hiatus warn, cancelled err. Anything else (finished, unknown, an old server
// that sends no status) is the neutral info dot.
export function seriesStatus(s: SeriesSummary): StatusKind {
  switch (s.status) {
    case 'releasing':
      return 'ok';
    case 'hiatus':
      return 'warn';
    case 'cancelled':
      return 'err';
    default:
      return 'info';
  }
}

export type SeriesAcquisition = 'missing' | 'partial' | 'complete';

type Counted = Pick<
  SeriesSummary,
  | 'contentType'
  | 'granularity'
  | 'volumes'
  | 'downloaded'
  | 'downloadedChapters'
  | 'totalVolumes'
  | 'totalChapters'
  | 'ownedThroughChapter'
>;

const chapterTyped = (s: Pick<SeriesSummary, 'contentType'>): boolean =>
  s.contentType === 'manga' || s.contentType === 'comic';

/** Chapters with a file of their own (manga and comics only; never ebooks/audio). */
export function ownedChapterFiles(s: Pick<SeriesSummary, 'contentType' | 'downloadedChapters'>) {
  return chapterTyped(s) ? (s.downloadedChapters ?? 0) : 0;
}

/**
 * Owned units are counted by chapter rather than volume: chapter-granularity
 * series that carry chapter figures, and manga / comics whose only files are
 * chapter files (no volume file). Same rule as the web library card
 * (`cardCounts`).
 */
export function countsChapters(s: Counted): boolean {
  const chapterFiles = ownedChapterFiles(s);
  if (s.downloaded === 0 && chapterFiles > 0) return true;
  return s.granularity === 'chapter' && Math.floor(s.ownedThroughChapter ?? 0) + chapterFiles > 0;
}

/** Owned / total units: chapters for chapter-counted series, else volumes. */
export function ownedUnits(s: Counted): { owned: number; total: number } {
  if (countsChapters(s)) {
    return {
      owned: Math.max(Math.floor(s.ownedThroughChapter ?? 0), ownedChapterFiles(s)),
      total: s.totalChapters ?? 0,
    };
  }
  const total = s.totalVolumes && s.totalVolumes > 0 ? s.totalVolumes : s.volumes;
  return { owned: s.downloaded, total };
}

/** Something is on disk to open: a volume file, or (manga/comics) a chapter file. */
export function hasOnDisk(
  s: Pick<SeriesSummary, 'contentType' | 'downloaded' | 'downloadedChapters'>,
) {
  return s.downloaded > 0 || ownedChapterFiles(s) > 0;
}

// How much of the series is owned. Uses the known total when the server sends
// one, else the tracked volume count (chapters for chapter-counted series).
// Same rule as web acquisitionState.
export function seriesAcquisition(s: Counted): SeriesAcquisition {
  const { owned, total } = ownedUnits(s);
  if (owned === 0) return 'missing';
  return total > 0 && owned >= total ? 'complete' : 'partial';
}

export const ACQUISITION_LABEL: Record<SeriesAcquisition, string> = {
  missing: 'Missing',
  partial: 'Partial',
  complete: 'Complete',
};

// Spoken publication status, e.g. "Releasing". Undefined when the server sends
// none, so the label simply omits it.
export function publicationLabel(s: SeriesSummary): string | undefined {
  const raw = s.status?.trim();
  if (!raw) return undefined;
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

// Screen-reader label for a library card or row: title, type, publication
// status, then ownership, e.g. "Berserk, Manga, Releasing, Acquisition: Partial".
export function seriesA11yLabel(s: SeriesSummary): string {
  return [
    s.title,
    TYPE_LABEL[s.contentType],
    publicationLabel(s),
    `Acquisition: ${ACQUISITION_LABEL[seriesAcquisition(s)]}`,
  ]
    .filter(Boolean)
    .join(', ');
}

// Detail-screen ownership dot (not publication status): complete → ok, partial
// or missing against a known total → warn, nothing known yet → info.
export function ownershipStatus(s: SeriesSummary): StatusKind {
  if (s.volumes > 0) return s.downloaded >= s.volumes ? 'ok' : 'warn';
  return s.downloaded > 0 ? 'ok' : 'info';
}

// Mono caption under a card/row, e.g. "12 / 27 VOLS", "120 / 200 CH" or
// "EPUB - 3.8 MiB". Adapter over the shared formatter that web also uses.
export function seriesMetaLine(s: SeriesSummary): string {
  // Chapter-granularity series track chapters on the row itself; the volume
  // counts would print volume numbers as chapters (same rule as web).
  const chapters = s.granularity === 'chapter' || countsChapters(s);
  return logicMetaLine({
    contentType: toContentTypeKey(s.contentType),
    granularity: chapters ? 'chapter' : 'volume',
    owned: chapters
      ? Math.max(Math.floor(s.ownedThroughChapter ?? 0), ownedChapterFiles(s))
      : s.downloaded,
    total: chapters
      ? (s.totalChapters ?? null)
      : s.totalVolumes && s.totalVolumes > 0
        ? s.totalVolumes
        : s.volumes,
    status: s.status ?? null,
    primaryFormat: s.primaryFormat ?? null,
    sizeBytes: s.sizeBytes ?? null,
  });
}

const VOLUME_STATUS: Record<Volume['status'], StatusKind> = {
  imported: 'ok',
  downloaded: 'ok',
  downloading: 'live',
  wanted: 'warn',
  unaired: 'info',
  failed: 'err',
};

export function volumeStatus(status: Volume['status']): StatusKind {
  return VOLUME_STATUS[status];
}

// A volume counts as "missing" when it isn't owned yet.
export function isVolumeMissing(status: Volume['status']): boolean {
  return status === 'wanted' || status === 'unaired' || status === 'failed';
}
