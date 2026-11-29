import {
  Activity,
  Calendar,
  Compass,
  Folder,
  FolderTree,
  LayoutDashboard,
  Library,
  Plus,
  ScanSearch,
  type LucideIcon,
} from 'lucide-react';
import { parseReadableKey, type ContentType } from '@bookkeeprr/types';
import { SETTINGS_NAV } from '@/components/shell/settings-nav';
import { CLOUD_FEATURES_ENABLED } from '@/lib/features';
import type { LibrarySearchResult } from '@/server/openapi/schemas/library';

/**
 * Pure model for the global search palette: the static pages/actions list,
 * section building, filter cycling, highlight splitting and the per-row
 * labels. Kept free of React so it is unit-testable.
 */

export type ItemKind = 'series' | 'collection' | 'group' | 'page' | 'action' | 'discover';

export type PaletteItem = {
  /** Unique within a render; used for the option element id. */
  id: string;
  kind: ItemKind;
  title: string;
  /** Mono sub-line (already joined). */
  sub?: string;
  icon?: LucideIcon;
  contentType?: ContentType;
  coverUrl?: string | null;
  /** 0-100 reading progress for the cover strip. */
  pct?: number;
  /** Where choosing the item goes. */
  href: string;
  /** Verb shown on the active row: Open, Continue, Resume, Go, Run, Search. */
  hint: string;
  /** Extra words a static page/action matches on. */
  keys?: string;
};

export type Section = { title: string; items: PaletteItem[] };

export type Filter = 'all' | 'series' | 'collection' | 'group' | 'page';

export const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'series', label: 'Series' },
  { key: 'collection', label: 'Collections' },
  { key: 'group', label: 'Groups' },
  { key: 'page', label: 'Pages & actions' },
];

/** Tab / Shift+Tab: the next (or previous) filter, wrapping. */
export function cycleFilter(current: Filter, backwards = false): Filter {
  const i = FILTERS.findIndex((f) => f.key === current);
  const n = FILTERS.length;
  return FILTERS[(i + (backwards ? n - 1 : 1)) % n]!.key;
}

// ─── Static pages and actions ────────────────────────────────────────────────

const MAIN_PAGES: PaletteItem[] = [
  {
    id: 'page-library',
    kind: 'page',
    title: 'Library',
    icon: Library,
    href: '/library',
    hint: 'Go',
    keys: 'library series shelf',
  },
  {
    id: 'page-calendar',
    kind: 'page',
    title: 'Calendar',
    icon: Calendar,
    href: '/calendar',
    hint: 'Go',
    keys: 'calendar releases upcoming',
  },
  {
    id: 'page-discover',
    kind: 'page',
    title: 'Discover',
    icon: Compass,
    href: '/discover',
    hint: 'Go',
    keys: 'discover trending add browse',
  },
  {
    id: 'page-activity',
    kind: 'page',
    title: 'Activity',
    icon: Activity,
    href: '/activity',
    hint: 'Go',
    keys: 'activity downloads queue',
  },
  {
    id: 'page-dashboard',
    kind: 'page',
    title: 'Dashboard',
    icon: LayoutDashboard,
    href: '/dashboard',
    hint: 'Go',
    keys: 'dashboard home stats',
  },
];

type PagedItem = PaletteItem & { adminOnly?: boolean };

const SETTINGS_PAGES: PagedItem[] = SETTINGS_NAV.flatMap((group) =>
  group.items
    .filter((item) => CLOUD_FEATURES_ENABLED || !item.hidden)
    .map<PagedItem>((item) => ({
      id: `page-${item.href}`,
      kind: 'page',
      title: `Settings · ${item.label}`,
      sub: group.label,
      icon: item.icon,
      href: item.href,
      hint: 'Go',
      keys: `settings ${group.label} ${item.label} ${item.keywords}`,
      adminOnly: item.adminOnly,
    })),
);

function strip({ adminOnly: _adminOnly, ...item }: PagedItem): PaletteItem {
  return item;
}

/** Every page, admin-only settings pages included. */
export const PAGES: PaletteItem[] = [...MAIN_PAGES, ...SETTINGS_PAGES.map(strip)];

/** The pages a viewer may open: admin-only settings pages only for admins. */
export function pagesFor(isAdmin: boolean): PaletteItem[] {
  return [...MAIN_PAGES, ...SETTINGS_PAGES.filter((p) => isAdmin || !p.adminOnly).map(strip)];
}

/** The "Jump to" shortcuts shown before anything is typed. */
export const JUMP_TO: PaletteItem[] = MAIN_PAGES.slice(0, 4);

const ALL_ACTIONS: PagedItem[] = [
  {
    id: 'action-add',
    kind: 'action',
    title: 'Add a series',
    sub: 'Search Discover for something new',
    icon: Plus,
    href: '/discover',
    hint: 'Run',
    keys: 'add new series',
  },
  {
    id: 'action-scan',
    kind: 'action',
    title: 'Scan library folders',
    sub: 'Find files added outside bookkeeprr',
    icon: ScanSearch,
    href: '/library/import',
    hint: 'Run',
    keys: 'scan import folder files',
    adminOnly: true,
  },
  {
    id: 'action-rename',
    kind: 'action',
    title: 'Rename all',
    sub: 'Re-apply naming templates',
    icon: FolderTree,
    href: '/library?action=rename-all',
    hint: 'Run',
    keys: 'rename organize naming all',
    adminOnly: true,
  },
];

/** Every action, admin-only ones included. */
export const ACTIONS: PaletteItem[] = ALL_ACTIONS.map(strip);

/** The actions a viewer may run: scanning and renaming the library are admin-only. */
export function actionsFor(isAdmin: boolean): PaletteItem[] {
  return ALL_ACTIONS.filter((a) => isAdmin || !a.adminOnly).map(strip);
}

/** Case-insensitive match of a static page/action on title, sub and keys. */
export function matchesStatic(item: PaletteItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return `${item.title} ${item.sub ?? ''} ${item.keys ?? ''}`.toLowerCase().includes(q);
}

// ─── Server data → rows ──────────────────────────────────────────────────────

export type SearchResponse = LibrarySearchResult;
export type SeriesHit = SearchResponse['series'][number];
export type CollectionHit = SearchResponse['collections'][number];
export type GroupHit = SearchResponse['groups'][number];

/** Web reader route for a readable key; null when the key is malformed. */
export function readerHref(readableKey: string): string | null {
  try {
    const p = parseReadableKey(readableKey);
    return p.kind === 'audio' ? `/read/v/${p.volumeId}` : `/read/f/${p.fileId}`;
  } catch {
    return null;
  }
}

/** Content-type aware ownership label. */
export function ownedLabel(contentType: ContentType, owned: number, total: number): string {
  if (contentType === 'ebook' || contentType === 'audiobook') {
    return owned > 0 ? 'In library' : 'Missing';
  }
  const unit = contentType === 'comic' ? 'issues' : 'vols';
  return total > 0 ? `${owned} / ${total} ${unit}` : `${owned} ${unit}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function seriesItem(hit: SeriesHit): PaletteItem {
  const href = hit.resume ? readerHref(hit.resume.readableKey) : null;
  const via =
    hit.matchedField === 'altTitle'
      ? `also known as ${hit.matchedText}`
      : hit.matchedField === 'author'
        ? `by ${hit.matchedText}`
        : null;
  const sub = [
    hit.matchedField === 'author' ? null : hit.author,
    ownedLabel(hit.contentType, hit.owned, hit.total),
    hit.groupName ?? 'Library root',
    hit.progressPercent !== null ? `${hit.progressPercent}% read` : null,
    via,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id: `series-${hit.id}`,
    kind: 'series',
    title: hit.title,
    sub,
    contentType: hit.contentType,
    coverUrl: hit.coverUrl,
    pct: hit.progressPercent ?? undefined,
    href: href ?? `/library/${hit.id}`,
    hint: href ? (hit.contentType === 'audiobook' ? 'Resume' : 'Continue') : 'Open',
  };
}

export function collectionItem(hit: CollectionHit): PaletteItem {
  const books =
    hit.totalBooks && hit.totalBooks > 0
      ? `${hit.memberCount} / ${hit.totalBooks} books`
      : plural(hit.memberCount, 'book', 'books');
  const sub = [
    hit.matchedField === 'author' ? `by ${hit.matchedText}` : hit.author,
    'Collection',
    books,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id: `collection-${hit.id}`,
    kind: 'collection',
    title: hit.name,
    sub,
    contentType: hit.contentType,
    coverUrl: hit.coverUrl,
    href: `/library/series/${hit.id}`,
    hint: 'Open',
  };
}

export function groupItem(hit: GroupHit): PaletteItem {
  const parts = [
    hit.path !== hit.name ? hit.path : null,
    hit.subgroupCount > 0 ? plural(hit.subgroupCount, 'group', 'groups') : null,
    plural(hit.seriesCount, 'series', 'series'),
  ];
  return {
    id: `group-${hit.id}`,
    kind: 'group',
    title: hit.name,
    sub: ['Group', ...parts].filter(Boolean).join(' · '),
    icon: Folder,
    href: `/library?group=${hit.id}`,
    hint: 'Open',
  };
}

export function discoverItem(query: string): PaletteItem {
  const q = query.trim();
  return {
    id: 'discover',
    kind: 'discover',
    title: `Search Discover for "${q}"`,
    sub: 'Find it on AniList, MangaDex, OpenLibrary and more, then add it',
    icon: Compass,
    href: `/discover?q=${encodeURIComponent(q)}`,
    hint: 'Search',
  };
}

export const DISCOVER_SECTION_TITLE = 'Not in your library?';

/** Continue-reading entry as served by GET /api/reader/progress. */
export type ContinueEntry = {
  readableKey: string;
  seriesId: number;
  contentType: string;
  position: number;
  finished: boolean;
  title: string | null;
  coverUrl: string | null;
};

const CONTENT_TYPES: ContentType[] = ['manga', 'comic', 'light_novel', 'ebook', 'audiobook'];

export function continueItems(entries: ContinueEntry[], max = 4): PaletteItem[] {
  return entries
    .filter((e) => !e.finished && e.position > 0 && e.position < 0.999)
    .slice(0, max)
    .map((e) => {
      const contentType = (CONTENT_TYPES as string[]).includes(e.contentType)
        ? (e.contentType as ContentType)
        : 'manga';
      const pct = Math.round(Math.max(0, Math.min(1, e.position)) * 100);
      return {
        id: `continue-${e.readableKey}`,
        kind: 'series' as const,
        title: e.title ?? 'Untitled',
        sub: `${pct}% read`,
        contentType,
        coverUrl: e.coverUrl,
        pct,
        href: readerHref(e.readableKey) ?? `/library/${e.seriesId}`,
        hint: contentType === 'audiobook' ? 'Resume' : 'Continue',
      };
    });
}

/** Sections for the palette body. */
export function buildSections(input: {
  query: string;
  filter: Filter;
  data: SearchResponse | undefined;
  continueEntries: ContinueEntry[];
  /** Admin-only settings pages are listed only for admins. */
  isAdmin?: boolean;
}): Section[] {
  const q = input.query.trim();
  if (!q) {
    return [
      { title: 'Continue', items: continueItems(input.continueEntries) },
      { title: 'Jump to', items: JUMP_TO },
      { title: 'Actions', items: actionsFor(input.isAdmin === true) },
    ].filter((s) => s.items.length > 0);
  }
  const f = input.filter;
  const out: Section[] = [];
  const d = input.data;
  if (d && (f === 'all' || f === 'series')) {
    out.push({ title: 'In your library', items: d.series.map(seriesItem) });
  }
  if (d && (f === 'all' || f === 'collection')) {
    out.push({ title: 'Collections', items: d.collections.map(collectionItem) });
  }
  if (d && (f === 'all' || f === 'group')) {
    out.push({ title: 'Groups', items: d.groups.map(groupItem) });
  }
  if (f === 'all' || f === 'page') {
    out.push({
      title: 'Pages & actions',
      items: [...pagesFor(input.isAdmin === true), ...actionsFor(input.isAdmin === true)].filter(
        (i) => matchesStatic(i, q),
      ),
    });
  }
  out.push({ title: DISCOVER_SECTION_TITLE, items: [discoverItem(q)] });
  return out.filter((s) => s.items.length > 0);
}

/** Hits counted in "N in your library" (everything except the Discover row). */
export function libraryHitCount(sections: Section[]): number {
  return sections
    .filter((s) => s.title !== DISCOVER_SECTION_TITLE)
    .reduce((n, s) => n + s.items.length, 0);
}

/** Split text around the first case-insensitive occurrence of query. */
export function splitHighlight(
  text: string,
  query: string,
): { before: string; match: string; after: string } | null {
  const q = query.trim();
  if (!q) return null;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return null;
  return {
    before: text.slice(0, i),
    match: text.slice(i, i + q.length),
    after: text.slice(i + q.length),
  };
}

// ─── Recent searches (per browser) ───────────────────────────────────────────

export const RECENT_KEY = 'bookkeeprr.search.recent';
const RECENT_MAX = 5;

type KV = Pick<Storage, 'getItem' | 'setItem'>;

export function loadRecent(storage: KV | null): string[] {
  try {
    const raw = storage?.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === 'string').slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

/** Record a query (most recent first, de-duplicated case-insensitively). */
export function pushRecent(storage: KV | null, query: string): string[] {
  const q = query.trim();
  const prev = loadRecent(storage);
  if (!q) return prev;
  const next = [q, ...prev.filter((p) => p.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX);
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked (private mode): keep the in-memory list only.
  }
  return next;
}
