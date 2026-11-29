/**
 * Pure helpers behind the Library screen (no React): sort options and the
 * client-side sort, facet counts, the browse / flat item list (groups, book
 * series, series), card badges and the header stats line.
 */
import { formatBytes } from '@bookkeeprr/logic';
import type { ContentType, SeriesSummary } from '@/api/schemas';
import type { BookSeriesSummary } from '@/api/schemas/book-series';
import type {
  LibraryFresh,
  LibraryHealth,
  LibraryMon,
  LibraryRead,
  LibrarySort,
} from '@/state/libraryFilterStore';
import { applyLibraryFilters, type LibraryFacets } from './applyFilters';
import { countsChapters, ownedChapterFiles, ownedUnits, seriesAcquisition } from './seriesMeta';
import { childrenOf, type GroupNode } from './groups/lib';

/** Chip order and plural chip labels (mock `TYPE_ORDER` / `TYPE_TAB`). */
export const TYPE_ORDER: ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];
export const TYPE_TAB: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  novel: 'Light novels',
  ebook: 'eBooks',
  audio: 'Audiobooks',
};

export const SORT_OPTIONS: ReadonlyArray<{ value: LibrarySort; label: string }> = [
  { value: 'added_at:desc', label: 'Recently added' },
  { value: 'updated:desc', label: 'Recently updated' },
  { value: 'added_at:asc', label: 'Oldest added' },
  { value: 'title:asc', label: 'Title, A-Z' },
  { value: 'title:desc', label: 'Title, Z-A' },
  { value: 'type', label: 'Media type' },
  { value: 'volumes:desc', label: 'Most volumes' },
  { value: 'progress:asc', label: 'Least progress' },
];

export function sortLabel(sort: LibrarySort): string {
  return SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Recently added';
}

export const READ_OPTIONS: ReadonlyArray<{ value: LibraryRead; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'unfinished', label: 'Unfinished' },
  { value: 'unread', label: 'Unread' },
  { value: 'reading', label: 'In progress' },
  { value: 'finished', label: 'Finished' },
];
export const MON_OPTIONS: ReadonlyArray<{ value: LibraryMon; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'monitored', label: 'Monitored' },
  { value: 'unmonitored', label: 'Unmonitored' },
];
export const FRESH_OPTIONS: ReadonlyArray<{ value: LibraryFresh; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New this week' },
];
export const HEALTH_OPTIONS: ReadonlyArray<{ value: LibraryHealth; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'complete', label: 'Complete' },
  { value: 'missing', label: 'Missing' },
  { value: 'downloading', label: 'Downloading' },
  { value: 'error', label: 'Error' },
];

/** The subset of sorts the server understands; the rest sort client-side. */
export function apiSortFor(sort: LibrarySort): 'added_at:desc' | 'added_at:asc' | 'title:asc' {
  return sort === 'added_at:asc' || sort === 'title:asc' ? sort : 'added_at:desc';
}

/** Live counts per facet option, each computed with the other facets applied. */
export function facetCounts<K extends 'read' | 'mon' | 'health' | 'fresh'>(
  rows: SeriesSummary[],
  facets: LibraryFacets,
  key: K,
  options: ReadonlyArray<{ value: NonNullable<LibraryFacets[K]> }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of options) {
    out[String(o.value)] = applyLibraryFilters(rows, { ...facets, [key]: o.value }).length;
  }
  return out;
}

export function typeCounts(rows: SeriesSummary[]): Record<ContentType, number> {
  const out: Record<ContentType, number> = { manga: 0, comic: 0, novel: 0, ebook: 0, audio: 0 };
  for (const r of rows) out[r.contentType] += 1;
  return out;
}

export type LibraryItem =
  | { kind: 'group'; group: GroupNode }
  | { kind: 'book'; book: BookSeriesSummary; members: SeriesSummary[] }
  | { kind: 'series'; series: SeriesSummary };

export function itemKey(it: LibraryItem): string {
  return it.kind === 'group'
    ? `g${it.group.id}`
    : it.kind === 'book'
      ? `b${it.book.id}`
      : `s${it.series.id}`;
}

/** Book series content type in the library's vocabulary. */
export function bookType(b: BookSeriesSummary): ContentType {
  return b.contentType === 'audiobook' ? 'audio' : 'ebook';
}

/** Title without a leading article, for A-Z ordering and the letter index. */
export function sortTitle(title: string): string {
  return title.trim().replace(/^(the|a|an)\s+/i, '');
}

/**
 * Index letter of a title: A-Z after dropping a leading The / A / An, else
 * '#'. Accents fold to their base letter (É -> E), matching the A-Z sort
 * (`localeCompare` with base sensitivity), so a title is filed where it sorts.
 */
export function letterOf(title: string): string {
  const c = sortTitle(title)
    .charAt(0)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return c >= 'A' && c <= 'Z' ? c.charAt(0) : '#';
}

const byTitle = (a: string, b: string) =>
  sortTitle(a).localeCompare(sortTitle(b), undefined, { sensitivity: 'base' });

const landedAt = (s: SeriesSummary) => (s.lastFileAt ? Date.parse(s.lastFileAt) || 0 : 0);

const progressRatio = (s: SeriesSummary) => (s.volumes > 0 ? s.downloaded / s.volumes : 1);

interface Sortable {
  item: LibraryItem;
  title: string;
  /** Position in the server's (already sorted) row order. */
  index: number;
  type: ContentType;
  volumes: number;
  progress: number;
  /** Newest file landed (ms), 0 when none: the Recently updated sort. */
  updated: number;
}

function compare(sort: LibrarySort, a: Sortable, b: Sortable): number {
  switch (sort) {
    case 'title:asc':
      return byTitle(a.title, b.title);
    case 'title:desc':
      return byTitle(b.title, a.title);
    case 'type':
      return TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || byTitle(a.title, b.title);
    case 'updated:desc':
      return b.updated - a.updated || a.index - b.index;
    case 'volumes:desc':
      return b.volumes - a.volumes || a.index - b.index;
    case 'progress:asc':
      return a.progress - b.progress || a.index - b.index;
    default:
      // added_at:* - the server already ordered the rows.
      return a.index - b.index;
  }
}

/** Sort plain rows (flat mode) with the same rules as the item list. */
export function sortRows(rows: SeriesSummary[], sort: LibrarySort): SeriesSummary[] {
  return rows
    .map((s, index) => ({
      item: { kind: 'series', series: s } as LibraryItem,
      title: s.title,
      index,
      type: s.contentType,
      volumes: s.volumes,
      progress: progressRatio(s),
      updated: landedAt(s),
      s,
    }))
    .sort((a, b) => compare(sort, a, b))
    .map((x) => x.s);
}

/**
 * What the Library shows. Browse mode (`flat` false): the open group's child
 * groups (alphabetical) first, then book series and series directly in it,
 * sorted together; a book series stands in for its member series. Flat mode
 * (type chip, facet or search on): every matching series, no groups, members
 * listed individually (mirrors the web).
 */
export function buildLibraryItems(args: {
  rows: SeriesSummary[];
  groups: GroupNode[];
  cwd: number | null;
  flat: boolean;
  sort: LibrarySort;
  memberMap: Map<number, number>;
  bookSeriesList: BookSeriesSummary[];
}): LibraryItem[] {
  const { rows, groups, cwd, flat, sort, memberMap, bookSeriesList } = args;
  if (flat) return sortRows(rows, sort).map((series) => ({ kind: 'series', series }));

  const out: LibraryItem[] = childrenOf(groups, cwd).map((group) => ({ kind: 'group', group }));
  const scope = rows.filter((s) => s.groupId === cwd);
  // Looked up once per series below: indexOf / find per series made this
  // quadratic (a 1500-series library took seconds on a debug build).
  const indexOfRow = new Map<SeriesSummary, number>();
  rows.forEach((r, i) => indexOfRow.set(r, i));
  const bookById = new Map(bookSeriesList.map((b) => [b.id, b] as const));
  const entries: Sortable[] = [];
  const books = new Map<number, Sortable & { members: SeriesSummary[] }>();
  scope.forEach((s) => {
    const index = indexOfRow.get(s) ?? 0;
    const bsId = memberMap.get(s.id);
    const bs = bsId !== undefined ? bookById.get(bsId) : undefined;
    if (bs) {
      const existing = books.get(bs.id);
      if (existing) {
        existing.members.push(s);
        existing.volumes += s.volumes;
        existing.index = Math.min(existing.index, index);
        existing.updated = Math.max(existing.updated, landedAt(s));
        return;
      }
      const members = [s];
      const entry = {
        item: { kind: 'book', book: bs, members } as LibraryItem,
        title: bs.name,
        index,
        type: bookType(bs),
        volumes: s.volumes,
        progress: 1,
        updated: landedAt(s),
        members,
      };
      books.set(bs.id, entry);
      entries.push(entry);
      return;
    }
    entries.push({
      item: { kind: 'series', series: s },
      title: s.title,
      index,
      type: s.contentType,
      volumes: s.volumes,
      progress: progressRatio(s),
      updated: landedAt(s),
    });
  });
  for (const b of books.values()) {
    b.progress = b.members.reduce((a, m) => a + progressRatio(m), 0) / b.members.length;
  }
  entries.sort((a, b) => compare(sort, a, b));
  return [...out, ...entries.map((e) => e.item)];
}

/** Series count an item stands for (a book series counts its members). */
export function seriesCountOf(items: LibraryItem[]): number {
  return items.reduce(
    (a, it) => a + (it.kind === 'book' ? it.members.length : it.kind === 'series' ? 1 : 0),
    0,
  );
}

export type BadgeToneKey = 'ok' | 'warn' | 'err' | 'info' | 'neutral';

/**
 * Cover health badge (mock `HealthBadge`): downloading `NN%`, error, partial
 * `owned / total`, missing; nothing when complete.
 */
export function healthBadge(
  s: SeriesSummary,
  liveProgress: number | null | undefined,
): { tone: BadgeToneKey; label: string; downloading?: boolean } | null {
  if (typeof liveProgress === 'number' && liveProgress >= 0) {
    return { tone: 'info', label: `${Math.round(liveProgress * 100)}%`, downloading: true };
  }
  if (s.health === 'downloading') return { tone: 'info', label: 'Downloading', downloading: true };
  if (s.health === 'error') return { tone: 'err', label: 'Error' };
  const acq = seriesAcquisition(s);
  if (acq === 'complete') return null;
  if (acq === 'partial') {
    const { owned, total } = ownedUnits(s);
    return { tone: 'warn', label: `${owned} / ${total}` };
  }
  return { tone: 'neutral', label: 'Missing' };
}

/** Publication status dot next to the count line; finished / unknown show none. */
export function publicationDot(
  s: Pick<SeriesSummary, 'status'>,
): { tone: 'ok' | 'warn' | 'err'; label: string } | null {
  switch (s.status?.toLowerCase()) {
    case 'releasing':
    case 'ongoing':
      return { tone: 'ok', label: 'Ongoing' };
    case 'hiatus':
      return { tone: 'warn', label: 'Hiatus' };
    case 'cancelled':
      return { tone: 'err', label: 'Cancelled' };
    default:
      return null;
  }
}

/**
 * Header stats as parts, for the shortcut buttons (series clears filters,
 * monitored filters, groups scrolls to the strip). Null when empty.
 */
export function statsParts(
  rows: SeriesSummary[],
  groupCount: number,
  total?: number,
): { series: string; monitored: string; groups: string; size: string | null } | null {
  const n = total ?? rows.length;
  if (n === 0) return null;
  const monitored = rows.filter((r) => r.monitored).length;
  const bytes = rows.reduce((a, r) => a + (r.sizeBytes ?? 0), 0);
  return {
    series: `${n} series`,
    monitored: `${monitored} monitored`,
    groups: `${groupCount} ${groupCount === 1 ? 'group' : 'groups'}`,
    size: bytes > 0 ? formatBytes(bytes) : null,
  };
}

/** Header stats line, e.g. "12 series · 9 monitored · 3 groups · 4.2 GiB". */
export function statsLine(rows: SeriesSummary[], groupCount: number, total?: number): string {
  const p = statsParts(rows, groupCount, total);
  if (!p) return 'Nothing here yet';
  return [p.series, p.monitored, p.groups, ...(p.size ? [p.size] : [])].join(' · ');
}

/** Phone grid columns for a cover size (S / M / L = 4 / 3 / 2). */
export function phoneColumns(size: 's' | 'm' | 'l'): number {
  return size === 's' ? 4 : size === 'l' ? 2 : 3;
}

/** Target cover width on a phone turned to landscape, per cover size. */
export const PHONE_TILE_TARGET = { s: 80, m: 110, l: 160 } as const;

/**
 * Phone grid columns for the window. Portrait keeps the fixed 4 / 3 / 2; in
 * landscape the count follows the width (as many tiles of about the target
 * width as fit) so one cover is not taller than the window. Never below the
 * portrait count. `contentWidth` is the window width minus the side insets and
 * the page gutters.
 */
export function phoneColumnsFor(
  size: 's' | 'm' | 'l',
  windowWidth: number,
  windowHeight: number,
  contentWidth: number,
  gap = 12,
): number {
  const base = phoneColumns(size);
  if (!(windowWidth > windowHeight)) return base;
  if (!(contentWidth > 0)) return base;
  const fit = Math.floor((contentWidth + gap) / (PHONE_TILE_TARGET[size] + gap));
  return Math.max(base, fit);
}

/** The A-Z index shows for title sorts once 8+ items are in view. */
export function showsLetterIndex(sort: LibrarySort, itemCount: number): boolean {
  return (sort === 'title:asc' || sort === 'title:desc') && itemCount >= 8;
}

/**
 * Short, content-type aware count line for cards and rows (mock `countLine`):
 * "17 / 19 vols", "57 / 58 issues", "120 ch", "EPUB · 3.8 MiB", "M4B · 612.0 MiB".
 */
export function countLine(s: SeriesSummary): string {
  const fmt = s.primaryFormat?.toUpperCase();
  const size = s.sizeBytes ? formatBytes(s.sizeBytes) : null;
  if (s.contentType === 'audio' || s.contentType === 'ebook') {
    if (s.downloaded === 0) return `${fmt ? `${fmt} · ` : ''}not on disk`;
    return [fmt ?? (s.contentType === 'audio' ? 'Audio' : 'eBook'), size]
      .filter(Boolean)
      .join(' · ');
  }
  if (s.granularity === 'chapter' || countsChapters(s)) {
    const owned = Math.max(Math.floor(s.ownedThroughChapter ?? 0), ownedChapterFiles(s));
    return s.totalChapters ? `${owned} / ${s.totalChapters} ch` : `${owned} ch`;
  }
  const unit = s.contentType === 'comic' ? 'issues' : 'vols';
  const total = s.totalVolumes && s.totalVolumes > 0 ? s.totalVolumes : s.volumes;
  return total ? `${s.downloaded} / ${total} ${unit}` : `${s.downloaded} ${unit}`;
}

/** Group tile sub line, e.g. "2 groups · 1 book series · 3 series" ("Empty" when nothing). */
export function groupCountsLine(c: { groups: number; bookSeries: number; series: number }): string {
  const parts = [
    c.groups ? `${c.groups} ${c.groups === 1 ? 'group' : 'groups'}` : null,
    c.series ? `${c.series} series` : null,
    c.bookSeries ? `${c.bookSeries} book series` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Empty';
}

/** Verb for the long-press "read" action, content-type aware. */
export function readVerb(type: ContentType, readState: SeriesSummary['readState']): string {
  if (type === 'audio') return readState === 'reading' ? 'Resume listening' : 'Listen';
  return readState === 'reading' ? 'Resume reading' : 'Read';
}
