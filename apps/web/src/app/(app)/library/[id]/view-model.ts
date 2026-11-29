/**
 * Pure view-model helpers for the series detail page. Everything the page shows
 * about what is on disk, what is missing and what to read next is derived here
 * so the rules are unit-testable and shared by the hero, tabs and rail.
 *
 * Content-type aware: manga and light novels count volumes, comics count
 * issues, ebook series count books and audiobooks are a single listenable item.
 */
import { parseReadableKey } from '@bookkeeprr/types';
import type { ContentType } from '@bookkeeprr/types';
import type {
  ChapterRow,
  DownloadRow,
  LibraryFileRow,
  ReleaseRow,
  SeriesRow,
  VolumeRow,
} from '@/server/db/schema';
import type { DownloadClientKind } from '@/server/db/downloads';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import { fmtRuntime, formatBytes } from '@/lib/format';
import {
  anilistMangaUrl,
  audibleUrl,
  googleBooksIsbnUrl,
  mangadexMangaUrl,
  novelUpdatesUrl,
  openLibraryUrl,
} from '@/lib/external-links';

export type ReadMark = 'unread' | 'reading' | 'finished';

/* ---------- units ---------- */

export type Units = {
  /** "Volume" */
  one: string;
  /** "volumes" */
  many: string;
  /** Tab label, e.g. "Volumes". */
  tab: string;
};

export function unitsFor(contentType: ContentType): Units {
  switch (contentType) {
    case 'comic':
      return { one: 'Issue', many: 'issues', tab: 'Issues' };
    case 'ebook':
      return { one: 'Book', many: 'books', tab: 'Books' };
    case 'audiobook':
      return { one: 'Part', many: 'parts', tab: 'Parts' };
    default:
      return { one: 'Volume', many: 'volumes', tab: 'Volumes' };
  }
}

/** Short per-item label: "Vol. 3", "#3", "Book 3", "Part 3". */
export function unitLabel(contentType: ContentType, n: number | string): string {
  switch (contentType) {
    case 'comic':
      return `#${n}`;
    case 'ebook':
      return `Book ${n}`;
    case 'audiobook':
      return `Part ${n}`;
    default:
      return `Vol. ${n}`;
  }
}

/** An audiobook, or an ebook that is one book (not a series of books). */
export function isSingleItem(series: Pick<SeriesRow, 'contentType' | 'totalVolumes'>): boolean {
  if (series.contentType === 'audiobook') return true;
  return series.contentType === 'ebook' && (series.totalVolumes ?? 1) <= 1;
}

/** Search query focused on one volume / issue / chapter. */
export function focusQuery(
  title: string,
  contentType: ContentType,
  kind: 'volume' | 'chapter',
  n: number | string,
): string {
  if (kind === 'chapter') return `${title} ${n}`;
  if (contentType === 'comic') return `${title} #${n}`;
  if (contentType === 'manga' || contentType === 'light_novel') {
    const num = typeof n === 'number' ? n : Number(n);
    return Number.isFinite(num) ? `${title} v${String(num).padStart(2, '0')}` : `${title} v${n}`;
  }
  return title;
}

/* ---------- dates ---------- */

function toDate(v: Date | number | string | null | undefined): Date | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** YYYY-MM-DD in UTC, so server and client render the same string. */
export function isoDay(v: Date | number | string | null | undefined): string | null {
  return toDate(v)?.toISOString().slice(0, 10) ?? null;
}

/** "Mar 11, 2024" in UTC. */
export function longDay(v: Date | number | string | null | undefined): string | null {
  const d = toDate(v);
  if (!d) return null;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/* ---------- downloads ---------- */

export type ActiveDownload = {
  /** Completed / importing downloads count as 100%. */
  status?: DownloadRow['status'];
  targetKind: 'volume' | 'chapter' | 'batch';
  targetLow: number | null;
  targetHigh: number | null;
  /** 0..1 when the client reports it (Suwayomi, and torrents over their selected files). */
  progress: number | null;
  bytesDownloaded: number;
  sizeBytes: number;
};

/** Map a download + its release (as the DAL returns them) to an ActiveDownload. */
export function toActiveDownload(row: {
  download: Pick<DownloadRow, 'status' | 'progress' | 'bytesDownloaded'>;
  release: Pick<ReleaseRow, 'targetKind' | 'targetLow' | 'targetHigh' | 'sizeBytes'>;
}): ActiveDownload {
  return {
    status: row.download.status,
    targetKind: row.release.targetKind,
    targetLow: row.release.targetLow,
    targetHigh: row.release.targetHigh,
    progress: row.download.progress,
    bytesDownloaded: row.download.bytesDownloaded,
    sizeBytes: row.release.sizeBytes,
  };
}

/**
 * Membership lookup for numbers (volume or chapter) covered by in-flight
 * downloads. A ReadonlyMap satisfies it, so callers and tests can pass either.
 */
export type DownloadingLookup = {
  has(n: number): boolean;
  /** 0..100 percent when known, null when unknown, undefined when not covered. */
  get(n: number): number | null | undefined;
};

/** Tolerance for comparing fractional numbers (10.5, 9.5) read from the DB. */
const NUMBER_EPSILON = 1e-9;

/**
 * Numbers (volume or chapter) covered by an in-flight download, with a 0..100
 * percent when known. Volume/batch releases cover volumes; chapter releases
 * cover chapters. Each release is kept as its inclusive [low, high] range so
 * exact decimals (10.5) and ranges with decimal ends (9.5-10.5) match, as do
 * decimal volumes inside an integer batch (2.5 inside 1-3).
 */
export function downloadingNumbers(
  rows: readonly ActiveDownload[],
  unit: 'volume' | 'chapter',
): DownloadingLookup {
  const ranges: { lo: number; hi: number; pct: number | null }[] = [];
  for (const r of rows) {
    const isChapter = r.targetKind === 'chapter';
    if ((unit === 'chapter') !== isChapter) continue;
    if (r.targetLow == null) continue;
    const hi = r.targetHigh ?? r.targetLow;
    // Ranges are matched by bounds (never enumerated), so a long chapter batch
    // (1-1050) costs the same as a single chapter; only drop nonsense ranges.
    if (!Number.isFinite(r.targetLow) || !Number.isFinite(hi) || hi < r.targetLow) continue;
    // The client's own progress covers only the files selected for download, so
    // it reaches 100% when some are deselected; bytes / release size is the
    // fallback for rows the watcher has not reported a progress for yet.
    const frac =
      r.status === 'completed' || r.status === 'importing'
        ? 1
        : r.progress != null
          ? r.progress
          : r.sizeBytes > 0
            ? Math.min(1, r.bytesDownloaded / r.sizeBytes)
            : null;
    ranges.push({ lo: r.targetLow, hi, pct: frac == null ? null : Math.round(frac * 100) });
  }
  const covering = (n: number) =>
    ranges.filter((g) => n >= g.lo - NUMBER_EPSILON && n <= g.hi + NUMBER_EPSILON);
  return {
    has: (n) => covering(n).length > 0,
    get: (n) => {
      const hits = covering(n);
      if (hits.length === 0) return undefined;
      let best: number | null = null;
      for (const h of hits) if (h.pct != null) best = best == null ? h.pct : Math.max(best, h.pct);
      return best;
    },
  };
}

/* ---------- volumes ---------- */

export type VolumeState =
  | 'owned'
  | 'importing'
  | 'downloading'
  | 'queued'
  | 'searching'
  | 'missing'
  | 'upcoming'
  | 'unmonitored';

/**
 * Released, not on disk and not already on its way: the user can search for it.
 * Unmonitored and searching tiles keep their own labels but stay findable.
 */
export function isFindable(state: VolumeState): boolean {
  return state === 'missing' || state === 'unmonitored' || state === 'searching';
}

export type VolumeTile = {
  id: number;
  number: number;
  /** "Volume 3" unless the volume has its own title. */
  title: string;
  coverUrl: string | null;
  /** Release day or year, for the caption. */
  released: string | null;
  state: VolumeState;
  /** Download percent while downloading. */
  dlPct: number | null;
  /** Live transfer rate in bytes/s while downloading (from the acquisition endpoint). */
  speedBps: number | null;
  /** Live seconds remaining while downloading. */
  etaSeconds: number | null;
  /** The download client handling this volume. */
  client: DownloadClientKind | null;
  read: ReadMark;
  /** The volume's own file (not a chapter file). */
  file: { id: number; path: string } | null;
};

function parseMeta(json: string | null | undefined): { coverUrl?: unknown; releaseYear?: unknown } {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function buildVolumeTiles(input: {
  contentType: ContentType;
  volumes: readonly VolumeRow[];
  files: readonly LibraryFileRow[];
  readStates?: ReadonlyMap<number, ReadMark>;
  downloading?: DownloadingLookup;
  now?: Date;
}): VolumeTile[] {
  const units = unitsFor(input.contentType);
  const now = input.now ?? new Date();
  const fileByVolume = new Map<number, LibraryFileRow>();
  for (const f of input.files) {
    if (f.volumeId !== null && f.chapterId === null && !fileByVolume.has(f.volumeId)) {
      fileByVolume.set(f.volumeId, f);
    }
  }
  return [...input.volumes]
    .sort((a, b) => a.number - b.number)
    .map((v) => {
      const f = fileByVolume.get(v.id) ?? null;
      const meta = parseMeta(v.metadataJson);
      const releaseDate = toDate(v.releaseDate);
      const released =
        isoDay(releaseDate) ??
        (typeof meta.releaseYear === 'number' ? String(meta.releaseYear) : null);
      let state: VolumeState;
      let dlPct: number | null = null;
      if (f) state = 'owned';
      else if (input.downloading?.has(v.number)) {
        state = 'downloading';
        dlPct = input.downloading.get(v.number) ?? null;
      } else if (releaseDate && releaseDate.getTime() > now.getTime()) state = 'upcoming';
      else state = 'missing';
      return {
        id: v.id,
        number: v.number,
        title: v.title?.trim() ? v.title : `${units.one} ${v.number}`,
        coverUrl: typeof meta.coverUrl === 'string' ? meta.coverUrl : null,
        released,
        state,
        dlPct,
        speedBps: null,
        etaSeconds: null,
        client: null,
        read: f ? (input.readStates?.get(v.id) ?? 'unread') : 'unread',
        file: f ? { id: f.id, path: f.path } : null,
      };
    });
}

/**
 * Overlay the live acquisition states onto the server-rendered tiles. Volume
 * units match tiles by id (`unitId === tile.id`); tiles without a unit (and every tile when there
 * is no data yet) stay as they are. A server-rendered owned tile never drops
 * back to an in-flight state.
 */
export function applyAcquisition(
  tiles: VolumeTile[],
  acq: SeriesAcquisition | undefined,
): VolumeTile[] {
  if (!acq) return tiles;
  const volumes = acq.units.filter((u) => u.kind === 'volume');
  return tiles.map((t) => {
    if (t.state === 'owned') return t;
    const u = volumes.find((v) => v.unitId === t.id);
    if (!u) return t;
    return {
      ...t,
      state: u.state,
      dlPct: u.progress != null ? Math.round(u.progress * 100) : t.dlPct,
      speedBps: u.speedBps,
      etaSeconds: u.etaSeconds,
      client: u.client,
    };
  });
}

/* ---------- chapters ---------- */

/** Chapter ids a bundled volume file holds; null for an ordinary volume file or unreadable JSON. */
export function bundledChapterIds(json: string | null | undefined): Set<number> | null {
  if (json == null) return null;
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return null;
    return new Set(v.filter((x): x is number => typeof x === 'number'));
  } catch {
    return null;
  }
}

/**
 * Chapter files whose chapter is not inside a volume file yet (no volume, the
 * volume has no file, or a bundle that doesn't list it). Sorted by chapter.
 */
export function looseChapterFiles(
  files: readonly LibraryFileRow[],
  chapters: readonly ChapterRow[],
): { file: LibraryFileRow; chapter: ChapterRow }[] {
  const volumeCoverage = new Map<number, Set<number> | null>();
  for (const f of files) {
    if (f.chapterId !== null || f.volumeId === null) continue;
    const held = bundledChapterIds(f.bundledChapterIdsJson);
    const prev = volumeCoverage.get(f.volumeId);
    if (prev === null || held === null) volumeCoverage.set(f.volumeId, null);
    else volumeCoverage.set(f.volumeId, new Set([...(prev ?? []), ...held]));
  }
  const byId = new Map(chapters.map((c) => [c.id, c]));
  const out: { file: LibraryFileRow; chapter: ChapterRow }[] = [];
  for (const f of files) {
    if (f.chapterId === null) continue;
    const chapter = byId.get(f.chapterId);
    if (!chapter) continue;
    if (chapter.volumeId !== null && volumeCoverage.has(chapter.volumeId)) {
      const held = volumeCoverage.get(chapter.volumeId);
      if (held === null || held?.has(chapter.id)) continue;
    }
    out.push({ file: f, chapter });
  }
  return out.sort((a, b) => a.chapter.numberSort - b.chapter.numberSort);
}

/**
 * A chapter is present when it owns a library file, or its parent volume is
 * present (volume-format series store chapters inside a volume's single file).
 */
export function isChapterPresent(
  hasOwnFile: boolean,
  volumeId: number | null,
  presentVolumeIds?: ReadonlySet<number>,
): boolean {
  if (hasOwnFile) return true;
  return volumeId != null && (presentVolumeIds?.has(volumeId) ?? false);
}

export type ChapterItem = {
  id: number;
  numberText: string;
  numberSort: number;
  title: string;
  released: string | null;
  volumeNumber: number | null;
  /** On disk: its own file, its volume's file, or covered by the owned-through cutoff. */
  present: boolean;
  downloading: boolean;
  readHref: string | null;
  /** The chapter's own file (re-routable). */
  file: { id: number; path: string } | null;
  /** The volume file that holds this chapter (bundle-aware), when there is one. */
  volumeFileId: number | null;
};

/**
 * The volume file (not a chapter file) that holds a chapter: an ordinary volume
 * file holds every chapter of its volume, a bundled one only the chapters it
 * lists. Same rule as `looseChapterFiles` and the bundler, so a chapter mapped
 * to a volume after the volume was bundled reads as missing.
 */
export function volumeFileForChapter(
  files: readonly LibraryFileRow[],
): (chapter: Pick<ChapterRow, 'id' | 'volumeId'>) => LibraryFileRow | null {
  const byVolume = new Map<number, { file: LibraryFileRow; held: Set<number> | null }[]>();
  for (const f of files) {
    if (f.chapterId !== null || f.volumeId === null) continue;
    const list = byVolume.get(f.volumeId) ?? [];
    list.push({ file: f, held: bundledChapterIds(f.bundledChapterIdsJson) });
    byVolume.set(f.volumeId, list);
  }
  return (chapter) => {
    if (chapter.volumeId === null) return null;
    const hit = byVolume
      .get(chapter.volumeId)
      ?.find((v) => v.held === null || v.held.has(chapter.id));
    return hit?.file ?? null;
  };
}

export function buildChapterItems(input: {
  chapters: readonly ChapterRow[];
  volumes: readonly VolumeRow[];
  files: readonly LibraryFileRow[];
  ownedThroughChapter?: number | null;
  downloading?: DownloadingLookup;
}): ChapterItem[] {
  const volumeFileOf = volumeFileForChapter(input.files);
  const fileByChapter = new Map<number, LibraryFileRow>();
  for (const f of input.files) if (f.chapterId !== null) fileByChapter.set(f.chapterId, f);
  const volNumber = new Map(input.volumes.map((v) => [v.id, v.number]));
  return [...input.chapters]
    .sort((a, b) => a.numberSort - b.numberSort)
    .map((c) => {
      const lf = fileByChapter.get(c.id);
      const vf = volumeFileOf(c);
      const covered =
        input.ownedThroughChapter != null && c.numberSort <= input.ownedThroughChapter;
      const present = lf != null || vf != null || covered;
      return {
        id: c.id,
        numberText: c.numberText,
        numberSort: c.numberSort,
        title: c.title?.trim() ? c.title : `Chapter ${c.numberText}`,
        released: isoDay(c.releaseDate),
        volumeNumber: c.volumeId != null ? (volNumber.get(c.volumeId) ?? null) : null,
        present,
        downloading: !present && (input.downloading?.has(c.numberSort) ?? false),
        readHref: lf
          ? `/read/f/${lf.id}`
          : vf && c.volumeId != null
            ? `/read/v/${c.volumeId}`
            : null,
        file: lf ? { id: lf.id, path: lf.path } : null,
        volumeFileId: vf?.id ?? null,
      };
    });
}

export type ChapterGroup<T> = { key: string; label: string; items: T[] };

/** Group chapter rows by volume, in order; chapters without a volume go last. */
export function groupByVolume<T extends { volumeNumber: number | null }>(
  items: readonly T[],
  contentType: ContentType,
): ChapterGroup<T>[] {
  const units = unitsFor(contentType);
  const groups = new Map<string, ChapterGroup<T>>();
  const order: { key: string; vol: number | null }[] = [];
  for (const it of items) {
    const key = it.volumeNumber == null ? 'none' : `v${it.volumeNumber}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        label: it.volumeNumber == null ? 'Not in a volume yet' : `${units.one} ${it.volumeNumber}`,
        items: [],
      };
      groups.set(key, g);
      order.push({ key, vol: it.volumeNumber });
    }
    g.items.push(it);
  }
  return order
    .sort((a, b) => (a.vol ?? Infinity) - (b.vol ?? Infinity))
    .map((o) => groups.get(o.key)!);
}

/* ---------- counts ---------- */

export type Holdings = {
  owned: number;
  total: number;
  /** Items that can be searched for right now (not on disk, not downloading, already out). */
  missing: number;
  /** Nothing of this series is on disk. */
  ownedNone: boolean;
  /** Hero chip noun, e.g. "volumes on disk". */
  noun: string;
};

export function holdings(input: {
  contentType: ContentType;
  granularity: 'volume' | 'chapter';
  single: boolean;
  files: readonly LibraryFileRow[];
  tiles: readonly VolumeTile[];
  chapters: readonly ChapterItem[];
}): Holdings {
  const ownedNone = input.files.length === 0;
  if (input.single) {
    return { owned: ownedNone ? 0 : 1, total: 1, missing: 0, ownedNone, noun: 'on disk' };
  }
  if (input.granularity === 'chapter') {
    const owned = input.chapters.filter((c) => c.present).length;
    const missing = input.chapters.filter((c) => !c.present && !c.downloading).length;
    return {
      owned,
      total: input.chapters.length,
      missing,
      ownedNone,
      noun: 'chapters on disk',
    };
  }
  const units = unitsFor(input.contentType);
  return {
    owned: input.tiles.filter((t) => t.state === 'owned').length,
    total: input.tiles.length,
    missing: input.tiles.filter((t) => isFindable(t.state)).length,
    ownedNone,
    noun: `${units.many} on disk`,
  };
}

/** Mono kind label next to the type pill: "19 volumes", "78 chapters", "16 h 10 min". */
export function kindLabel(
  series: Pick<
    SeriesRow,
    | 'contentType'
    | 'granularity'
    | 'totalVolumes'
    | 'totalChapters'
    | 'runtimeMinutes'
    | 'pageCount'
  >,
  single: boolean,
  knownVolumes: number,
): string | null {
  // A single item states its own fact instead of repeating the pill's type:
  // the runtime for an audiobook, the page count for an ebook, else nothing.
  if (single) {
    if (series.contentType === 'audiobook') {
      return series.runtimeMinutes ? fmtRuntime(series.runtimeMinutes) : null;
    }
    return series.pageCount ? `${series.pageCount} pages` : null;
  }
  if (series.granularity === 'chapter') {
    return series.totalChapters != null ? `${series.totalChapters} chapters` : 'Chapters';
  }
  const units = unitsFor(series.contentType);
  const n = series.totalVolumes ?? (knownVolumes > 0 ? knownVolumes : null);
  return n != null ? `${n} ${n === 1 ? units.one.toLowerCase() : units.many}` : units.tab;
}

/* ---------- read CTA ---------- */

export type ReadCta = {
  href: string;
  /** "Continue reading" / "Read" / "Continue listening" / "Listen". */
  label: string;
  detail: string | null;
  /** 0..100 when resuming. */
  pct: number | null;
};

export function buildReadCta(input: {
  series: Pick<SeriesRow, 'contentType' | 'runtimeMinutes' | 'pageCount'>;
  single: boolean;
  resume: { readableKey: string; position: number } | null;
  files: readonly LibraryFileRow[];
  volumes: readonly VolumeRow[];
  chapters: readonly ChapterRow[];
}): ReadCta | null {
  const ct = input.series.contentType;
  const audio = ct === 'audiobook';
  const volById = new Map(input.volumes.map((v) => [v.id, v]));
  const chById = new Map(input.chapters.map((c) => [c.id, c]));
  const where = (volumeId: number | null, chapterId: number | null): string | null => {
    if (chapterId != null) {
      const c = chById.get(chapterId);
      if (c) return `Chapter ${c.numberText}`;
    }
    if (!input.single && volumeId != null) {
      const v = volById.get(volumeId);
      if (v) return unitLabel(ct, v.number);
    }
    return null;
  };

  if (input.resume) {
    try {
      const p = parseReadableKey(input.resume.readableKey);
      const pct = Math.round(Math.max(0, Math.min(1, input.resume.position)) * 100);
      let href: string | null = null;
      let place: string | null = null;
      if (p.kind === 'audio') {
        href = `/read/v/${p.volumeId}`;
        place = where(p.volumeId, null);
      } else {
        href = `/read/f/${p.fileId}`;
        const f = input.files.find((x) => x.id === p.fileId);
        place = f ? where(f.volumeId, f.chapterId) : null;
      }
      if (href) {
        return {
          href,
          label: audio ? 'Continue listening' : 'Continue reading',
          detail: [place, `${pct}%`].filter(Boolean).join(' · '),
          pct,
        };
      }
    } catch {
      // malformed key: fall through to the first item on disk
    }
  }

  const label = audio ? 'Listen' : 'Read';
  const volumeFiles = input.files
    .filter((f) => f.volumeId !== null && f.chapterId === null && volById.has(f.volumeId))
    .sort((a, b) => volById.get(a.volumeId!)!.number - volById.get(b.volumeId!)!.number);
  // A single item's runtime / page count is already the header fact
  // (kindLabel), so the button doesn't repeat it.
  const firstVol = volumeFiles[0];
  if (firstVol) {
    return {
      href: `/read/v/${firstVol.volumeId}`,
      label,
      detail: input.single ? null : where(firstVol.volumeId, null),
      pct: null,
    };
  }
  const chapterFiles = input.files
    .filter((f) => f.chapterId !== null && chById.has(f.chapterId))
    .sort((a, b) => chById.get(a.chapterId!)!.numberSort - chById.get(b.chapterId!)!.numberSort);
  const firstCh = chapterFiles[0];
  if (firstCh) {
    return {
      href: `/read/f/${firstCh.id}`,
      label,
      detail: where(null, firstCh.chapterId),
      pct: null,
    };
  }
  const any = input.files[0];
  if (any) {
    return {
      href: any.volumeId != null ? `/read/v/${any.volumeId}` : `/read/f/${any.id}`,
      label,
      detail: null,
      pct: null,
    };
  }
  return null;
}

/* ---------- files, facts, links ---------- */

export function fileSummary(files: readonly LibraryFileRow[]): {
  format: string | null;
  size: string | null;
} {
  if (files.length === 0) return { format: null, size: null };
  const exts: string[] = [];
  for (const f of files) {
    const m = /\.([a-z0-9]{2,5})$/i.exec(f.path);
    const e = m?.[1]?.toUpperCase();
    if (e && !exts.includes(e)) exts.push(e);
  }
  const total = files.reduce((s, f) => s + (f.sizeBytes ?? 0), 0);
  return {
    format: exts.length === 0 ? null : exts.slice(0, 2).join(' / '),
    size: total > 0 ? formatBytes(total) : null,
  };
}

export type Fact = { k: string; v: string; mono?: boolean };

export function detailFacts(
  series: SeriesRow,
  files: readonly LibraryFileRow[],
  knownVolumes: number,
): Fact[] {
  const { format, size } = fileSummary(files);
  const dash = '-';
  const num = (n: number | null | undefined): string => (n == null ? dash : String(n));
  const common: Fact[] = [
    { k: 'Format', v: format ?? dash, mono: true },
    { k: 'Size on disk', v: size ?? dash, mono: true },
  ];
  const added: Fact = { k: 'Added', v: longDay(series.addedAt) ?? dash };
  switch (series.contentType) {
    case 'comic':
      return [
        // ComicVine issues are stored as chapter rows (totalChapters); volume
        // counts only apply to a comic tracked by trades.
        {
          k: 'Issues',
          v: num(series.totalChapters ?? series.totalVolumes ?? (knownVolumes || null)),
          mono: true,
        },
        { k: 'Publisher', v: series.publisher ?? dash },
        { k: 'Start year', v: num(series.startYear), mono: true },
        ...common,
        { k: 'ComicVine ID', v: num(series.comicvineId), mono: true },
        added,
      ];
    case 'ebook':
      return [
        { k: 'Pages', v: num(series.pageCount), mono: true },
        { k: 'Author', v: series.author ?? dash },
        ...common,
        { k: 'ISBN', v: series.isbn ?? dash, mono: true },
        added,
      ];
    case 'audiobook':
      return [
        {
          k: 'Runtime',
          v: series.runtimeMinutes ? fmtRuntime(series.runtimeMinutes) : dash,
          mono: true,
        },
        { k: 'Narrator', v: series.narrator ?? dash },
        ...common,
        { k: 'ASIN', v: series.asin ?? dash, mono: true },
        added,
      ];
    case 'light_novel':
      return [
        { k: 'Volumes', v: num(series.totalVolumes ?? (knownVolumes || null)), mono: true },
        { k: 'Chapters', v: num(series.totalChapters), mono: true },
        ...common,
        series.novelUpdatesSlug
          ? { k: 'NovelUpdates', v: series.novelUpdatesSlug, mono: true }
          : { k: 'AniList ID', v: num(series.anilistId), mono: true },
        added,
      ];
    default:
      return [
        { k: 'Volumes', v: num(series.totalVolumes ?? (knownVolumes || null)), mono: true },
        { k: 'Chapters', v: num(series.totalChapters), mono: true },
        ...common,
        { k: 'AniList ID', v: num(series.anilistId), mono: true },
        added,
      ];
  }
}

export function externalLinks(series: SeriesRow): { label: string; href: string }[] {
  const out: { label: string; href: string }[] = [];
  if (series.anilistId != null)
    out.push({ label: 'AniList', href: anilistMangaUrl(series.anilistId) });
  if (series.mangadexId) out.push({ label: 'MangaDex', href: mangadexMangaUrl(series.mangadexId) });
  if (series.novelUpdatesSlug)
    out.push({ label: 'NovelUpdates', href: novelUpdatesUrl(series.novelUpdatesSlug) });
  if (series.contentType === 'ebook' && series.openlibraryId)
    out.push({ label: 'OpenLibrary', href: openLibraryUrl(series.openlibraryId) });
  if (series.contentType === 'ebook' && series.isbn)
    out.push({ label: 'Google Books', href: googleBooksIsbnUrl(series.isbn) });
  if (series.contentType === 'audiobook' && series.asin)
    out.push({ label: 'Audible', href: audibleUrl(series.asin) });
  return out;
}

/* ---------- collection ---------- */

export type CollectionSummary = {
  id: number;
  name: string;
  /** This title's position in reading order, when known. */
  position: number | null;
  total: number;
  /** Up to three covers, this title first. */
  covers: (string | null)[];
};

export function collectionSummary(input: {
  id: number;
  name: string;
  totalBooks: number | null;
  seriesId: number;
  books: readonly { seriesId: number | null; position: number | null; coverUrl: string | null }[];
}): CollectionSummary {
  const self = input.books.find((b) => b.seriesId === input.seriesId) ?? null;
  const others = input.books.filter((b) => b !== self);
  const covers = [self, ...others]
    .filter((b): b is NonNullable<typeof b> => b != null)
    .slice(0, 3)
    .map((b) => b.coverUrl);
  return {
    id: input.id,
    name: input.name,
    position: self?.position ?? null,
    total: Math.max(input.totalBooks ?? 0, input.books.length),
    covers,
  };
}

export const STATUS_LABEL: Record<SeriesRow['status'], string> = {
  releasing: 'Ongoing',
  finished: 'Finished',
  hiatus: 'On hiatus',
  cancelled: 'Cancelled',
};

export const MONITOR_LABEL: Record<SeriesRow['monitoring'], string> = {
  all: 'Monitoring: all',
  missing: 'Monitoring: missing only',
  future: 'Monitoring: future only',
  none: 'Not monitored',
};
