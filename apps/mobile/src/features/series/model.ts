/**
 * Pure view model for the series detail screen. Mirrors the web
 * `library/[id]/view-model.ts` rules so both platforms agree on what is on
 * disk, what is missing and what to read next.
 *
 * Content-type aware: manga and light novels count volumes, comics count
 * issues, ebook series count books and audiobooks are a single listenable item.
 */
import { formatBytes } from '@bookkeeprr/logic';
import type {
  ContentType,
  ContinueReadingItem,
  LiveSearchResult,
  SeriesAcquisition,
  SeriesChapter,
  SeriesDetail,
  UnitState,
  StoredRelease,
  Volume,
} from '@/api/schemas';
import { pickReadUnit } from '@/features/library/volumeReader';

/* ---------- units ---------- */

export type Units = { one: string; many: string; tab: string };

export function unitsFor(ct: ContentType): Units {
  switch (ct) {
    case 'comic':
      return { one: 'Issue', many: 'issues', tab: 'Issues' };
    case 'ebook':
      return { one: 'Book', many: 'books', tab: 'Books' };
    case 'audio':
      return { one: 'Part', many: 'parts', tab: 'Parts' };
    default:
      return { one: 'Volume', many: 'volumes', tab: 'Volumes' };
  }
}

/** Short per-item label: "Vol. 3", "#3", "Book 3", "Part 3". */
export function unitLabel(ct: ContentType, n: number | string): string {
  switch (ct) {
    case 'comic':
      return `#${n}`;
    case 'ebook':
      return `Book ${n}`;
    case 'audio':
      return `Part ${n}`;
    default:
      return `Vol. ${n}`;
  }
}

/* ---------- re-route (move a file) ---------- */

export type RerouteKind = 'volume' | 'chapter';

export type RerouteUnit = {
  kind: RerouteKind;
  /** Segment label: "Volume", "Chapter", "Trade", "Issue", "Book", "Part". */
  label: string;
  /** Label of the number field. */
  field: string;
};

/**
 * The unit kinds a file can be moved to in a TARGET series (never the
 * source's). Books and audiobooks have no chapters, and a comic's volume row
 * is a trade while its chapter rows are issues, so this does not reuse
 * `unitsFor('comic')` (which calls volume rows "Issue").
 */
export function rerouteUnits(ct: ContentType): RerouteUnit[] {
  switch (ct) {
    case 'comic':
      return [
        { kind: 'volume', label: 'Trade', field: 'Trade number' },
        { kind: 'chapter', label: 'Issue', field: 'Issue number' },
      ];
    case 'ebook':
      return [{ kind: 'volume', label: 'Book', field: 'Book number' }];
    case 'audio':
      return [{ kind: 'volume', label: 'Part', field: 'Part number' }];
    default:
      return [
        { kind: 'volume', label: 'Volume', field: 'Volume number' },
        { kind: 'chapter', label: 'Chapter', field: 'Chapter number' },
      ];
  }
}

/** Where a file goes, in words: "Volume 1", "Chapter 12.5", "Trade 2", "Issue #14". */
export function rerouteTargetLabel(ct: ContentType, kind: RerouteKind, n: string): string {
  const unit = rerouteUnits(ct).find((u) => u.kind === kind) ?? rerouteUnits(ct)[0]!;
  return ct === 'comic' && kind === 'chapter' ? `Issue #${n}` : `${unit.label} ${n}`;
}

/**
 * Inline check of the number field against the server rules: a volume kind
 * takes a whole number of 1 or more, a chapter kind any non-empty text
 * ("12.5", "0"). Null when valid.
 */
export function rerouteNumberError(kind: RerouteKind, raw: string): string | null {
  const v = raw.trim();
  if (v === '') return 'Enter a number.';
  if (kind === 'chapter') return null;
  return /^\d+$/.test(v) && Number(v) >= 1 ? null : 'Enter a whole number, 1 or more.';
}

/**
 * The files of a volume a move would take: every volume-level file, oldest
 * first; older servers only name the first one. Empty for a unit owned only
 * through chapter files, which then offers no Move file.
 */
export function volumeFiles(
  v: Pick<Volume, 'libraryFileId' | 'libraryFiles'>,
): { id: number; format: string | null; sizeBytes: number | null }[] {
  if (v.libraryFiles && v.libraryFiles.length > 0) return v.libraryFiles;
  return v.libraryFileId != null ? [{ id: v.libraryFileId, format: null, sizeBytes: null }] : [];
}

/**
 * The files of a chapter a move would take: the chapter's own files when the
 * server lists them (empty for a chapter held only inside a volume file, which
 * then offers no Move file); older servers only give `fileId`.
 */
export function chapterFiles(
  c: Pick<SeriesChapter, 'fileId' | 'libraryFiles'>,
): { id: number; format: string | null; sizeBytes: number | null }[] {
  if (c.libraryFiles !== undefined) return c.libraryFiles;
  return c.fileId != null ? [{ id: c.fileId, format: null, sizeBytes: null }] : [];
}

/** An audiobook, or an ebook that is one book (not a series of books). */
export function isSingleItem(
  s: Pick<SeriesDetail, 'contentType' | 'volumes' | 'totalVolumes'>,
): boolean {
  if (s.contentType === 'audio') return true;
  return s.contentType === 'ebook' && s.volumes <= 1 && (s.totalVolumes ?? 1) <= 1;
}

export function granularityOf(s: Pick<SeriesDetail, 'granularity'>): 'volume' | 'chapter' {
  return s.granularity === 'chapter' ? 'chapter' : 'volume';
}

/** Search focus label for one unit: "Vol. 3", "#3", "Ch. 12". */
export function focusLabel(
  ct: ContentType,
  kind: 'volume' | 'chapter',
  n: number | string,
): string {
  return kind === 'chapter' ? `Ch. ${n}` : unitLabel(ct, n);
}

/** Indexer query focused on one unit (same rules as web `focusQuery`). */
export function focusQuery(
  title: string,
  ct: ContentType,
  kind: 'volume' | 'chapter',
  n: number | string,
): string {
  if (kind === 'chapter') return `${title} ${n}`;
  if (ct === 'comic') return `${title} #${n}`;
  if (ct === 'manga' || ct === 'novel') {
    const num = Number(n);
    return Number.isFinite(num) ? `${title} v${String(num).padStart(2, '0')}` : `${title} v${n}`;
  }
  return title;
}

/* ---------- volumes ---------- */

export type VolumeState = 'owned' | 'downloading' | 'upcoming' | 'missing';

export function volumeState(v: Pick<Volume, 'status' | 'libraryFileId'>): VolumeState {
  if (v.libraryFileId != null || v.status === 'imported' || v.status === 'downloaded') {
    return 'owned';
  }
  if (v.status === 'downloading') return 'downloading';
  if (v.status === 'unaired') return 'upcoming';
  return 'missing';
}

/** A unit (volume or chapter) overlaid with its live acquisition state. */
export type AcquiredUnit<T> = T & {
  state?: UnitState;
  progress?: number | null;
  speedBps?: number | null;
  etaSeconds?: number | null;
  client?: string | null;
};

/**
 * Overlay live acquisition state onto units, matched by `unitId`. Unmatched
 * units and units already owned on disk come back unchanged (same rules as the
 * web `applyAcquisition`).
 */
export function applyAcquisition<T extends { id: number }>(
  units: readonly T[],
  acquisition: SeriesAcquisition | undefined,
  isOwned: (u: T) => boolean = () => false,
): AcquiredUnit<T>[] {
  if (!acquisition) return [...units];
  const byId = new Map(acquisition.units.map((u) => [u.unitId, u]));
  return units.map((t) => {
    const u = byId.get(t.id);
    if (!u || isOwned(t)) return t;
    return {
      ...t,
      state: u.state,
      progress: u.progress,
      speedBps: u.speedBps,
      etaSeconds: u.etaSeconds,
      client: u.client,
    };
  });
}

/** Display names for the download client kinds the server reports. */
const CLIENT_NAMES: Record<string, string> = {
  qbittorrent: 'qBittorrent',
  rtorrent: 'rTorrent',
  suwayomi: 'Suwayomi',
};
export const clientName = (c: string): string => CLIENT_NAMES[c] ?? c;

/** Effective live state: the acquisition overlay wins over the detail's own flags. */
export function volumeLiveState(v: AcquiredUnit<Volume>): UnitState {
  return v.state ?? volumeState(v);
}
export function chapterLiveState(c: AcquiredUnit<SeriesChapter>): UnitState {
  return c.state ?? (c.present ? 'owned' : c.downloading ? 'downloading' : 'missing');
}

/** Download percent 0..100 from the live overlay, falling back to the detail's. */
export function livePct(u: {
  progress?: number | null | undefined;
  downloadPct?: number | null | undefined;
}): number | null {
  if (u.progress != null) return Math.round(Math.min(1, Math.max(0, u.progress)) * 100);
  return u.downloadPct ?? null;
}

/** Short state caption, also the accessibility text: "Queued · qBittorrent", "42%". */
export function liveCaption(
  state: UnitState,
  u: {
    client?: string | null | undefined;
    progress?: number | null | undefined;
    downloadPct?: number | null | undefined;
  },
): string {
  switch (state) {
    case 'searching':
      return 'Searching';
    case 'queued':
      return u.client ? `Queued · ${clientName(u.client)}` : 'Queued';
    case 'downloading': {
      const pct = livePct(u);
      return pct != null ? `${pct}%` : 'Downloading';
    }
    case 'importing':
      return 'Importing';
    case 'upcoming':
      return 'Not out yet';
    case 'unmonitored':
      return 'Not monitored';
    case 'owned':
      return 'On disk';
    default:
      return 'Not on disk';
  }
}

export function fmtSpeed(bps: number | null | undefined): string | null {
  if (bps == null || bps <= 0) return null;
  const kib = bps / 1024;
  return kib < 1024 ? `${Math.round(kib)} KiB/s` : `${(kib / 1024).toFixed(1)} MiB/s`;
}

export function fmtEta(seconds: number | null | undefined): string | null {
  if (seconds == null || seconds <= 0) return null;
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins} min left`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m left` : `${hrs}h left`;
}

export function sortedVolumes(list: readonly Volume[]): Volume[] {
  return [...list].sort((a, b) => Number(a.number) - Number(b.number));
}

/* ---------- holdings ---------- */

export type Holdings = {
  owned: number;
  total: number;
  /** Searchable now: not on disk, not downloading, already out. */
  missing: number;
  nothing: boolean;
};

export function holdings(
  s: SeriesDetail,
  single: boolean,
  chapters: readonly SeriesChapter[] | undefined,
): Holdings {
  const fileCount = s.files?.count ?? s.downloaded;
  const nothing = fileCount === 0 && s.downloaded === 0;
  if (single) return { owned: nothing ? 0 : 1, total: 1, missing: 0, nothing };
  if (granularityOf(s) === 'chapter' && chapters) {
    return {
      owned: chapters.filter((c) => c.present).length,
      total: chapters.length,
      missing: chapters.filter((c) => !c.present && !c.downloading).length,
      nothing,
    };
  }
  const states = s.volumesList.map(volumeState);
  return {
    owned: states.filter((x) => x === 'owned').length,
    total: s.volumesList.length,
    missing: states.filter((x) => x === 'missing').length,
    nothing,
  };
}

/**
 * Mono kind label next to the type pill: "19 volumes", "78 chapters". A single
 * item states its own fact instead of repeating the pill's type: "312 pages"
 * for an ebook, the runtime for an audiobook, or null (no line) when unknown.
 */
export function kindLabel(s: SeriesDetail, single: boolean): string | null {
  if (single) {
    if (s.contentType === 'audio') return s.runtimeMinutes ? fmtRuntime(s.runtimeMinutes) : null;
    return s.pageCount ? `${s.pageCount} pages` : null;
  }
  if (s.contentType === 'comic') {
    // Comics are issue-tracked; the ComicVine issue total is `totalChapters`.
    const n = s.totalChapters;
    return n != null ? `${n} ${n === 1 ? 'issue' : 'issues'}` : 'Issues';
  }
  if (granularityOf(s) === 'chapter') {
    return s.totalChapters != null ? `${s.totalChapters} chapters` : 'Chapters';
  }
  const u = unitsFor(s.contentType);
  const n = s.totalVolumes ?? (s.volumes > 0 ? s.volumes : null);
  return n != null ? `${n} ${n === 1 ? u.one.toLowerCase() : u.many}` : u.tab;
}

/* ---------- read CTA ---------- */

export type ReaderParams = { volumeId?: string; fileId?: string; unit?: 'chapter' };

export type ReadCta = {
  label: string;
  detail: string | null;
  /** 0..100 when resuming. */
  pct: number | null;
  params: ReaderParams;
};

export function readerParamsFor(
  ct: ContentType,
  v: Pick<Volume, 'id' | 'libraryFileId'>,
): ReaderParams | null {
  if (v.libraryFileId == null) return null;
  return ct === 'audio' ? { volumeId: String(v.id) } : { fileId: String(v.libraryFileId) };
}

export function fmtRuntime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function buildReadCta(
  s: SeriesDetail,
  single: boolean,
  continueItems: readonly ContinueReadingItem[] | undefined,
  /** The series' chapters: a manga / comic with only chapter files reads those. */
  chapters?: readonly SeriesChapter[],
): ReadCta | null {
  const audio = s.contentType === 'audio';
  const progress = (continueItems ?? []).find(
    (i) => i.seriesId === s.id && !i.finished && i.position > 0 && i.position < 0.999,
  );
  if (progress) {
    const pct = Math.round(Math.max(0, Math.min(1, progress.position)) * 100);
    const place =
      !single && progress.volumeNumber != null
        ? unitLabel(s.contentType, progress.volumeNumber)
        : null;
    const params: ReaderParams = progress.readableKey.startsWith('audio:vol:')
      ? { volumeId: progress.readableKey.slice('audio:vol:'.length) }
      : progress.readableKey.startsWith('page:file:')
        ? { fileId: progress.readableKey.slice('page:file:'.length) }
        : {};
    return {
      label: audio ? 'Continue listening' : 'Continue reading',
      detail: [place, `${pct}%`].filter(Boolean).join(' · '),
      pct,
      params,
    };
  }
  // Same pick as the library card's Read (in progress, else the first
  // unfinished after the furthest finished, else the next unread chapter).
  const unit = pickReadUnit(s.contentType, s.volumesList, single ? undefined : chapters);
  if (!unit) return null;
  if (unit.kind === 'chapter') return chapterReadCta(unit.chapter);
  const first = unit.volume;
  return {
    label: audio ? 'Listen' : 'Read',
    // A single item's runtime / page count is already the header fact
    // (kindLabel), so the button doesn't repeat it.
    detail: single ? 'Start from the beginning' : unitLabel(s.contentType, first.number),
    pct: null,
    params: readerParamsFor(s.contentType, first)!,
  };
}

/* ---------- facts ---------- */

export type Fact = { k: string; v: string; mono?: boolean };

function longDay(v: string | number | null | undefined): string | null {
  if (v == null) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function fileFacts(s: SeriesDetail): { format: string | null; size: string | null } {
  const bytes = s.files?.sizeBytes ?? s.sizeBytes ?? 0;
  return {
    format: s.files?.format ?? s.primaryFormat ?? null,
    size: bytes > 0 ? formatBytes(bytes) : null,
  };
}

export function detailFacts(s: SeriesDetail): Fact[] {
  const dash = '-';
  const num = (n: number | null | undefined): string => (n == null ? dash : String(n));
  const { format, size } = fileFacts(s);
  const common: Fact[] = [
    { k: 'Format', v: format ?? dash, mono: true },
    { k: 'Size on disk', v: size ?? dash, mono: true },
  ];
  const added: Fact = { k: 'Added', v: longDay(s.addedAt) ?? dash };
  const known = s.totalVolumes ?? (s.volumes || null);
  switch (s.contentType) {
    case 'comic':
      return [
        { k: 'Issues', v: num(s.totalChapters ?? null), mono: true },
        { k: 'Publisher', v: s.publisher ?? dash },
        { k: 'Start year', v: num(s.startYear), mono: true },
        ...common,
        { k: 'ComicVine ID', v: num(s.comicvineId), mono: true },
        added,
      ];
    case 'ebook':
      return [
        { k: 'Pages', v: num(s.pageCount), mono: true },
        { k: 'Author', v: s.author ?? dash },
        ...common,
        { k: 'ISBN', v: s.isbn ?? dash, mono: true },
        added,
      ];
    case 'audio':
      return [
        { k: 'Runtime', v: s.runtimeMinutes ? fmtRuntime(s.runtimeMinutes) : dash, mono: true },
        { k: 'Narrator', v: s.narrator ?? dash },
        ...common,
        { k: 'ASIN', v: s.asin ?? dash, mono: true },
        added,
      ];
    case 'novel':
      return [
        { k: 'Volumes', v: num(known), mono: true },
        { k: 'Chapters', v: num(s.totalChapters), mono: true },
        ...common,
        s.novelUpdatesSlug
          ? { k: 'NovelUpdates', v: s.novelUpdatesSlug, mono: true }
          : { k: 'AniList ID', v: num(s.anilistId), mono: true },
        added,
      ];
    default:
      return [
        { k: 'Volumes', v: num(known), mono: true },
        { k: 'Chapters', v: num(s.totalChapters), mono: true },
        ...common,
        { k: 'AniList ID', v: num(s.anilistId), mono: true },
        added,
      ];
  }
}

export const STATUS_META: Record<string, { label: string; tone: 'ok' | 'warn' | 'err' | null }> = {
  releasing: { label: 'Ongoing', tone: 'ok' },
  finished: { label: 'Finished', tone: null },
  hiatus: { label: 'On hiatus', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'err' },
};

export type Monitoring = 'all' | 'missing' | 'future' | 'none';

export const MONITOR_META: Record<Monitoring, { label: string; desc: string }> = {
  all: { label: 'All', desc: 'Grab anything missing and every new release.' },
  missing: { label: 'Missing only', desc: 'Fill gaps in what you have. Ignore new releases.' },
  future: { label: 'Future only', desc: 'Only grab releases that come out from now on.' },
  none: { label: 'None', desc: 'Never grab automatically. You can still search by hand.' },
};

/**
 * The monitoring modes a series offers. Single books (ebook, audiobook) only
 * have All / None: the server stores "Missing only" as All and "Future only"
 * as None for them.
 */
export function monitoringOptions(ct: ContentType): Monitoring[] {
  return ct === 'ebook' || ct === 'audio' ? ['all', 'none'] : ['all', 'missing', 'future', 'none'];
}

export function monitoringOf(s: SeriesDetail): Monitoring {
  return s.monitoring ?? (s.monitored ? 'all' : 'none');
}

export function parseTerms(json: string | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/* ---------- chapters ---------- */

export type ChapterFilter = 'all' | 'unread' | 'missing';

export type ChapterGroup<T extends SeriesChapter = SeriesChapter> = {
  key: string;
  label: string;
  items: T[];
};

/** Group chapters by volume, newest volume first; chapters without a volume go first. */
export function chapterGroups<T extends SeriesChapter>(
  chapters: readonly T[],
  filter: ChapterFilter,
  ct: ContentType,
  readOverride: ReadonlyMap<number, boolean> = new Map(),
): ChapterGroup<T>[] {
  const isRead = (c: SeriesChapter): boolean => readOverride.get(c.id) ?? c.read;
  const list = chapters.filter((c) =>
    filter === 'all' ? true : filter === 'unread' ? !isRead(c) : !c.present,
  );
  const u = unitsFor(ct);
  const groups = new Map<string, ChapterGroup<T> & { vol: number | null }>();
  for (const c of [...list].sort((a, b) => b.numberSort - a.numberSort)) {
    const key = c.volumeNumber == null ? 'none' : `v${c.volumeNumber}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        vol: c.volumeNumber,
        label: c.volumeNumber == null ? 'Not in a volume yet' : `${u.one} ${c.volumeNumber}`,
        items: [],
      };
      groups.set(key, g);
    }
    g.items.push(c);
  }
  return [...groups.values()]
    .sort((a, b) => (b.vol ?? Infinity) - (a.vol ?? Infinity))
    .map(({ key, label, items }) => ({ key, label, items }));
}

/* ---------- releases ---------- */

export type ReleaseItem = {
  key: string;
  title: string;
  indexer: string;
  sizeBytes: number;
  seeders: number;
  publishedAt: string;
  /** "Vol. 3", "Ch. 12", "Vols. 1-5" - which units the release fills. */
  target: string | null;
  score: number | null;
  /** Why it does not match the quality profile; null when it matches. */
  reason: string | null;
  /**
   * Why a stored release was permanently rejected (e.g. "stalled 2 times",
   * a failed file check); null when it was not. Not a matcher verdict.
   */
  rejected: string | null;
  ownership: 'none' | 'in-library' | 'downloading';
  /** A Suwayomi release the grabber would refuse (not from the linked manga). */
  stale: boolean;
  source: { kind: 'cached'; releaseId: number } | { kind: 'live'; result: LiveSearchResult };
};

const REASON_LABEL: Record<string, string> = {
  'granularity-mismatch': 'Grouped differently (chapters vs volumes)',
  'title-mismatch': "Title doesn't look like this series",
  'content-type-mismatch': 'Different content type',
  language: 'Language not allowed by the quality profile',
  size: 'Size outside the quality profile',
  'adult-filter': 'Blocked by the adult-content filter',
  'insufficient-seeders': 'Fewer seeders than the minimum',
  rejected: 'Rejected after an earlier failed download',
};

export function reasonLabel(reason: string): string {
  return REASON_LABEL[reason] ?? reason;
}

export function releaseTarget(
  ct: ContentType,
  kind: 'volume' | 'chapter' | 'batch',
  lo: number | null,
  hi: number | null,
): string | null {
  if (lo == null) return null;
  const range = hi != null && hi !== lo;
  if (kind === 'chapter') return range ? `Ch. ${lo}-${hi}` : `Ch. ${lo}`;
  if (range) {
    const prefix = ct === 'comic' ? '#' : ct === 'ebook' ? 'Books ' : 'Vols. ';
    return `${prefix}${lo}-${hi}`;
  }
  return unitLabel(ct, lo);
}

/**
 * One list for the Search releases sheet, same rules as the web dialog: live
 * results first (they carry the match verdict), then stored releases the live
 * search did not return; matches first, then score, then seeders.
 */
export function mergeReleases(
  ct: ContentType,
  stored: readonly StoredRelease[],
  live: readonly LiveSearchResult[] | null,
): ReleaseItem[] {
  const rows: ReleaseItem[] = [];
  const liveIds = new Set<number>();
  for (const r of live ?? []) {
    if (r.releaseId != null) liveIds.add(r.releaseId);
    rows.push({
      key: `live:${r.item.indexerId}:${r.item.guid}`,
      title: r.item.title,
      indexer: r.item.indexerName,
      sizeBytes: r.item.sizeBytes,
      seeders: r.item.seeders,
      publishedAt: r.item.publishedAt,
      target: releaseTarget(ct, r.parsed.targetKind, r.parsed.targetLow, r.parsed.targetHigh),
      score: r.matchResult.matches ? r.matchResult.score : null,
      reason: r.matchResult.matches ? null : r.matchResult.reason,
      rejected: null,
      ownership: r.ownership,
      stale: false,
      source: { kind: 'live', result: r },
    });
  }
  for (const r of stored) {
    if (liveIds.has(r.id)) continue;
    rows.push({
      key: `cached:${r.id}`,
      title: r.title,
      indexer:
        r.indexerKind === 'manual'
          ? 'Added manually'
          : r.indexerKind === 'suwayomi'
            ? 'Suwayomi'
            : (r.indexerName ?? 'Unknown indexer'),
      sizeBytes: r.sizeBytes,
      seeders: r.seeders,
      publishedAt: r.publishedAt,
      target: releaseTarget(ct, r.targetKind, r.targetLow, r.targetHigh),
      score: r.score,
      // Stored releases all matched; `rejectionReason` is why a download of
      // it was given up on, not a matcher verdict.
      reason: null,
      rejected: r.rejectedAt || r.rejectionReason ? (r.rejectionReason ?? 'rejected') : null,
      ownership: r.ownership,
      stale: r.indexerKind === 'suwayomi' && r.suwayomiStale === true,
      source: { kind: 'cached', releaseId: r.id },
    });
  }
  return rows.sort((x, y) => {
    const xm = x.reason === null ? 0 : 1;
    const ym = y.reason === null ? 0 : 1;
    if (xm !== ym) return xm - ym;
    const xr = x.rejected === null ? 0 : 1;
    const yr = y.rejected === null ? 0 : 1;
    if (xr !== yr) return xr - yr;
    const sd = (y.score ?? -1) - (x.score ?? -1);
    if (sd !== 0) return sd;
    return y.seeders - x.seeders;
  });
}

/** Short "seen" age: "3h ago", "2d ago". */
export function ago(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/* ---------- chapter files (manga / comics grabbed chapter by chapter) ---------- */

/** Read CTA for opening a chapter file (manga / comics). */
function chapterReadCta(c: SeriesChapter): ReadCta | null {
  if (c.fileId == null) return null;
  return {
    label: 'Read',
    detail: `Ch. ${c.number}`,
    pct: null,
    params: { fileId: String(c.fileId), unit: 'chapter' },
  };
}

export type ChapterDownloadChoice = {
  label: string;
  hint?: string | undefined;
  chapters: SeriesChapter[];
};

/**
 * Download-to-phone choices for a chapter-file series: the next 3 unread and
 * everything on disk. One entry per file (a bundle that holds several chapters
 * is downloaded once).
 */
export function chapterDownloadChoices(
  chapters: readonly SeriesChapter[],
): ChapterDownloadChoice[] {
  const seen = new Set<number>();
  const onDisk = [...chapters]
    .filter((c) => c.fileId != null)
    .sort((a, b) => a.numberSort - b.numberSort)
    .filter((c) => {
      if (seen.has(c.fileId!)) return false;
      seen.add(c.fileId!);
      return true;
    });
  const unread = onDisk.filter((c) => !c.read).slice(0, 3);
  return [
    ...(unread.length > 0 ? [{ label: 'Next 3 unread', chapters: unread }] : []),
    ...(onDisk.length > 0
      ? [
          {
            label: 'Everything on disk',
            hint: `${onDisk.length} ${onDisk.length === 1 ? 'chapter' : 'chapters'}`,
            chapters: onDisk,
          },
        ]
      : []),
  ];
}
