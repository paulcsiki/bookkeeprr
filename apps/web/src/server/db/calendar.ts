import { and, asc, eq, gte, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import { getDb } from './client';
import { chapters, downloads, libraryFiles, releases, series, volumes } from './schema';
import type { ContentType } from '@/server/content-type';

export type CalendarEntry = {
  date: string;
  /** `volume`: a dated volume row. `chapter`: a dated chapter / issue row
   *  (only with `units: 'all'`). */
  kind: 'volume' | 'chapter';
  /** Stable unique key across both kinds (`v<id>` / `c<id>`). */
  key: string;
  /** The volume (null for a chapter entry not linked to a volume). */
  volumeId: number | null;
  /** Volume number; null for chapter entries. */
  volumeNumber: number | null;
  volumeTitle: string | null;
  /** Chapter entries: the chapter / issue row and its number as shown. */
  chapterId: number | null;
  chapterNumber: string | null;
  seriesId: number;
  seriesTitle: string;
  contentType: ContentType;
  coverUrl: string | null;
  author: string | null;
  publisher: string | null;
  monitoring: 'none' | 'all' | 'future' | 'missing';
  /** The series' Future only floor when `monitoring` is `future`, else null. */
  futureFloor: number | null;
  /**
   * Whether this unit sits before the Future only start and so is never an
   * automatic grab target: true when monitoring is `future` and the floor is
   * unset or the unit is at or below it, false when it is above it or
   * monitoring is not `future`, null when the unit is not of the series'
   * tracked granularity (unknown).
   */
  preFloor: boolean | null;
  /** A library file is linked to this volume. */
  onDisk: boolean;
  /** An active download whose release covers this volume, if any. */
  download: CalendarDownload | null;
};

/** The floor fields for one entry; see `CalendarEntry.preFloor`. */
function floorFields(
  monitoring: CalendarEntry['monitoring'],
  floor: number | null,
  granularity: 'volume' | 'chapter',
  unit: { kind: 'volume' | 'chapter'; number: number | null },
): Pick<CalendarEntry, 'futureFloor' | 'preFloor'> {
  if (monitoring !== 'future') return { futureFloor: null, preFloor: false };
  if (unit.kind !== granularity || unit.number === null || !Number.isFinite(unit.number)) {
    return { futureFloor: floor, preFloor: null };
  }
  return { futureFloor: floor, preFloor: floor === null || unit.number <= floor };
}

export type CalendarDownloadStatus = 'queued' | 'downloading' | 'completed' | 'importing';

export type CalendarDownload = {
  status: CalendarDownloadStatus;
  /** 0..1: the client's own progress, else bytes downloaded over release size. */
  progress: number | null;
};

const ACTIVE_DOWNLOAD: CalendarDownloadStatus[] = [
  'queued',
  'downloading',
  'completed',
  'importing',
];
const STATUS_RANK: Record<CalendarDownloadStatus, number> = {
  importing: 4,
  completed: 3,
  downloading: 2,
  queued: 1,
};

function toYmdUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export type ListCalendarOptions = {
  /** Cap the rows read, taking the earliest release dates first. */
  limit?: number;
  /** Only releases of this content type. */
  contentType?: ContentType;
  /**
   * `volumes` (default): dated volume rows only. `all`: also dated chapter /
   * issue rows (MangaDex and NovelUpdates chapter publish dates, ComicVine issue
   * store dates) of series tracked by chapter (comics, chapter-granularity
   * series) or that have no dated volumes.
   */
  units?: 'volumes' | 'all';
};

export async function listCalendarEntries(
  from: Date,
  to: Date,
  opts: ListCalendarOptions = {},
): Promise<CalendarEntry[]> {
  const query = getDb()
    .select({
      volumeId: volumes.id,
      volumeNumber: volumes.number,
      volumeTitle: volumes.title,
      releaseDate: volumes.releaseDate,
      seriesId: series.id,
      contentType: series.contentType,
      titleEnglish: series.titleEnglish,
      titleRomaji: series.titleRomaji,
      titleNative: series.titleNative,
      coverUrl: series.coverUrl,
      author: series.author,
      publisher: series.publisher,
      monitoring: series.monitoring,
      granularity: series.granularity,
      futureFloorValue: series.futureFloor,
    })
    .from(volumes)
    .innerJoin(series, eq(volumes.seriesId, series.id))
    .where(
      and(
        isNotNull(volumes.releaseDate),
        gte(volumes.releaseDate, from),
        lt(volumes.releaseDate, to),
        opts.contentType ? eq(series.contentType, opts.contentType) : undefined,
      ),
    )
    .orderBy(asc(volumes.releaseDate), asc(volumes.id));
  const rows = await (opts.limit != null ? query.limit(opts.limit) : query);
  const state = await volumeStates(
    rows.map((r) => ({ volumeId: r.volumeId, seriesId: r.seriesId, number: r.volumeNumber })),
  );

  const volumeEntries: CalendarEntry[] = rows
    .filter((r): r is typeof r & { releaseDate: Date } => r.releaseDate !== null)
    .map((r) => ({
      date: toYmdUtc(r.releaseDate),
      kind: 'volume' as const,
      key: `v${r.volumeId}`,
      volumeId: r.volumeId,
      volumeNumber: r.volumeNumber,
      volumeTitle: r.volumeTitle,
      chapterId: null,
      chapterNumber: null,
      seriesId: r.seriesId,
      seriesTitle: r.titleEnglish ?? r.titleRomaji ?? r.titleNative ?? `Series #${r.seriesId}`,
      contentType: r.contentType,
      coverUrl: r.coverUrl,
      author: r.author,
      publisher: r.publisher,
      monitoring: r.monitoring,
      ...floorFields(r.monitoring, r.futureFloorValue, r.granularity, {
        kind: 'volume',
        number: r.volumeNumber,
      }),
      onDisk: state.onDisk.has(r.volumeId),
      download: state.downloads.get(r.volumeId) ?? null,
    }));

  const all: CalendarEntry[] =
    opts.units === 'all'
      ? [...volumeEntries, ...(await chapterEntries(from, to, opts))]
      : volumeEntries;
  all.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.seriesTitle !== b.seriesTitle) return a.seriesTitle.localeCompare(b.seriesTitle);
    if (a.kind !== b.kind) return a.kind === 'volume' ? -1 : 1;
    return unitSort(a) - unitSort(b);
  });
  return opts.limit != null ? all.slice(0, opts.limit) : all;
}

function unitSort(e: CalendarEntry): number {
  if (e.kind === 'volume') return e.volumeNumber ?? 0;
  const n = Number.parseFloat(e.chapterNumber ?? '');
  return Number.isFinite(n) ? n : 0;
}

/**
 * Dated chapter / issue rows inside [from, to) for series tracked by chapter
 * (comics store ComicVine issues as chapters; chapter-granularity series), or
 * that have no dated volume rows at all (e.g. NovelUpdates-only novels), so a
 * volume-tracked manga does not list every MangaDex chapter on top of its
 * volumes.
 */
async function chapterEntries(
  from: Date,
  to: Date,
  opts: ListCalendarOptions,
): Promise<CalendarEntry[]> {
  const db = getDb();
  const query = db
    .select({
      chapterId: chapters.id,
      numberText: chapters.numberText,
      numberSort: chapters.numberSort,
      chapterTitle: chapters.title,
      volumeId: chapters.volumeId,
      releaseDate: chapters.releaseDate,
      seriesId: series.id,
      contentType: series.contentType,
      titleEnglish: series.titleEnglish,
      titleRomaji: series.titleRomaji,
      titleNative: series.titleNative,
      coverUrl: series.coverUrl,
      author: series.author,
      publisher: series.publisher,
      monitoring: series.monitoring,
      granularity: series.granularity,
      futureFloorValue: series.futureFloor,
    })
    .from(chapters)
    .innerJoin(series, eq(chapters.seriesId, series.id))
    .where(
      and(
        isNotNull(chapters.releaseDate),
        gte(chapters.releaseDate, from),
        lt(chapters.releaseDate, to),
        opts.contentType ? eq(series.contentType, opts.contentType) : undefined,
        or(
          eq(series.contentType, 'comic'),
          eq(series.granularity, 'chapter'),
          sql`NOT EXISTS (SELECT 1 FROM ${volumes} WHERE ${volumes.seriesId} = ${series.id} AND ${volumes.releaseDate} IS NOT NULL)`,
        ),
      ),
    )
    .orderBy(asc(chapters.releaseDate), asc(chapters.id));
  const rows = await (opts.limit != null ? query.limit(opts.limit) : query);
  if (rows.length === 0) return [];

  const onDisk = new Set<number>();
  const files = await db
    .selectDistinct({ chapterId: libraryFiles.chapterId })
    .from(libraryFiles)
    .where(
      inArray(
        libraryFiles.chapterId,
        rows.map((r) => r.chapterId),
      ),
    );
  for (const f of files) if (f.chapterId !== null) onDisk.add(f.chapterId);
  const downloadsByChapter = await chapterDownloads(
    rows.map((r) => ({ chapterId: r.chapterId, seriesId: r.seriesId, numberSort: r.numberSort })),
  );

  return rows
    .filter((r): r is typeof r & { releaseDate: Date } => r.releaseDate !== null)
    .map((r) => ({
      date: toYmdUtc(r.releaseDate),
      kind: 'chapter' as const,
      key: `c${r.chapterId}`,
      volumeId: r.volumeId,
      volumeNumber: null,
      volumeTitle: r.chapterTitle,
      chapterId: r.chapterId,
      chapterNumber: r.numberText,
      seriesId: r.seriesId,
      seriesTitle: r.titleEnglish ?? r.titleRomaji ?? r.titleNative ?? `Series #${r.seriesId}`,
      contentType: r.contentType,
      coverUrl: r.coverUrl,
      author: r.author,
      publisher: r.publisher,
      monitoring: r.monitoring,
      ...floorFields(r.monitoring, r.futureFloorValue, r.granularity, {
        kind: 'chapter',
        number: r.numberSort,
      }),
      onDisk: onDisk.has(r.chapterId),
      download: downloadsByChapter.get(r.chapterId) ?? null,
    }));
}

/** Active downloads of chapter (or whole-series batch) releases covering each chapter. */
async function chapterDownloads(
  refs: { chapterId: number; seriesId: number; numberSort: number }[],
): Promise<Map<number, CalendarDownload>> {
  const out = new Map<number, CalendarDownload>();
  const seriesIds = [...new Set(refs.map((r) => r.seriesId))];
  const active = await getDb()
    .select({
      seriesId: releases.seriesId,
      targetKind: releases.targetKind,
      targetLow: releases.targetLow,
      targetHigh: releases.targetHigh,
      sizeBytes: releases.sizeBytes,
      status: downloads.status,
      progress: downloads.progress,
      bytesDownloaded: downloads.bytesDownloaded,
    })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .where(and(inArray(releases.seriesId, seriesIds), inArray(downloads.status, ACTIVE_DOWNLOAD)));
  for (const c of refs) {
    for (const d of active) {
      if (d.seriesId !== c.seriesId) continue;
      const covers =
        d.targetKind === 'chapter'
          ? d.targetLow !== null &&
            c.numberSort >= d.targetLow &&
            c.numberSort <= (d.targetHigh ?? d.targetLow)
          : d.targetKind === 'batch' && d.targetLow === null;
      if (!covers) continue;
      const status = d.status as CalendarDownloadStatus;
      const progress =
        d.progress !== null
          ? clamp01(d.progress)
          : d.sizeBytes > 0
            ? clamp01(d.bytesDownloaded / d.sizeBytes)
            : null;
      const prev = out.get(c.chapterId);
      if (!prev || STATUS_RANK[status] > STATUS_RANK[prev.status]) {
        out.set(c.chapterId, { status, progress });
      }
    }
  }
  return out;
}

type VolumeRef = { volumeId: number; seriesId: number; number: number };

/**
 * On-disk and active-download state for a set of volumes, in two queries.
 * A download covers a volume when its release belongs to the same series and
 * is a volume or batch release whose target range includes the volume number
 * (a batch with no range covers the whole series).
 */
async function volumeStates(vols: VolumeRef[]): Promise<{
  onDisk: Set<number>;
  downloads: Map<number, CalendarDownload>;
}> {
  const onDisk = new Set<number>();
  const out = new Map<number, CalendarDownload>();
  if (vols.length === 0) return { onDisk, downloads: out };
  const db = getDb();
  const volumeIds = [...new Set(vols.map((v) => v.volumeId))];
  const seriesIds = [...new Set(vols.map((v) => v.seriesId))];

  const files = await db
    .selectDistinct({ volumeId: libraryFiles.volumeId })
    .from(libraryFiles)
    .where(inArray(libraryFiles.volumeId, volumeIds));
  for (const f of files) if (f.volumeId !== null) onDisk.add(f.volumeId);

  const active = await db
    .select({
      seriesId: releases.seriesId,
      targetKind: releases.targetKind,
      targetLow: releases.targetLow,
      targetHigh: releases.targetHigh,
      sizeBytes: releases.sizeBytes,
      status: downloads.status,
      progress: downloads.progress,
      bytesDownloaded: downloads.bytesDownloaded,
    })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .where(and(inArray(releases.seriesId, seriesIds), inArray(downloads.status, ACTIVE_DOWNLOAD)));
  if (active.length === 0) return { onDisk, downloads: out };

  for (const v of vols) {
    for (const d of active) {
      if (d.seriesId !== v.seriesId || d.targetKind === 'chapter') continue;
      const covers =
        d.targetLow === null
          ? d.targetKind === 'batch'
          : v.number >= d.targetLow && v.number <= (d.targetHigh ?? d.targetLow);
      if (!covers) continue;
      const status = d.status as CalendarDownloadStatus;
      const progress =
        d.progress !== null
          ? clamp01(d.progress)
          : d.sizeBytes > 0
            ? clamp01(d.bytesDownloaded / d.sizeBytes)
            : null;
      const prev = out.get(v.volumeId);
      if (!prev || STATUS_RANK[status] > STATUS_RANK[prev.status]) {
        out.set(v.volumeId, { status, progress });
      }
    }
  }
  return { onDisk, downloads: out };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
