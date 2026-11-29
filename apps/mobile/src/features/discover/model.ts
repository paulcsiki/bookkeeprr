// Pure Discover helpers: content-type order and labels, provider names, the
// browse row -> provider map, metadata source states and add-option rules.
// No React, no I/O, so every rule here is unit-tested directly.
import type { ContentType } from '@/api/schemas';
import type { BrowseRow } from '@/api/hooks/useDiscoverBrowse';
import type { DiscoverProviderError } from '@/api/hooks/useDiscoverSearch';
import type { DiscoverSource } from '@/api/hooks/useDiscoverSources';
import type { Monitoring } from '@/api/add-body';
import { META_SOURCES, type MetaId } from '@/features/settings/sources/metadata';

/** Discover's type chip order (the design's order, not the library's). */
export const DISCOVER_TYPES: readonly ContentType[] = ['manga', 'novel', 'comic', 'ebook', 'audio'];

/** Plural chip labels (mock `TYPE_TAB`). */
export const TYPE_TAB: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  novel: 'Light novels',
  ebook: 'eBooks',
  audio: 'Audiobooks',
};

const PROVIDER_NAME: Record<string, string> = {
  anilist: 'AniList',
  mangadex: 'MangaDex',
  mal: 'MyAnimeList',
  comicvine: 'ComicVine',
  openlibrary: 'Open Library',
  googlebooks: 'Google Books',
  itunes: 'Apple Books',
  audnex: 'Audible',
  nyt: 'New York Times',
  librivox: 'LibriVox',
  novelupdates: 'NovelUpdates',
  suwayomi: 'Suwayomi',
};

/** Display name of a provider id (falls back to the id). */
export function providerName(id: string): string {
  return PROVIDER_NAME[id] ?? id;
}

/** "AniList didn't answer" / "AniList and MangaDex didn't answer". */
export function providerErrorSummary(errors: readonly DiscoverProviderError[]): string {
  const names = [...new Set(errors.map((e) => providerName(e.provider)))];
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} didn't answer`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} didn't answer`;
}

/** Which metadata providers serve which content type (server PROVIDER_CONTENT_TYPES). */
export const PROVIDER_TYPES: Record<string, readonly ContentType[]> = {
  anilist: ['manga', 'novel'],
  mal: ['manga'],
  mangadex: ['manga'],
  comicvine: ['comic'],
  openlibrary: ['ebook'],
  audnex: ['audio'],
  novelupdates: ['novel'],
};

const API_TYPE: Record<string, ContentType> = {
  manga: 'manga',
  comic: 'comic',
  light_novel: 'novel',
  ebook: 'ebook',
  audiobook: 'audio',
};

/** API long-form content type to the app's short form (unknown -> null). */
export function apiType(t: string | null | undefined): ContentType | null {
  return t ? (API_TYPE[t] ?? null) : null;
}

// Mirror of the server's ROW_PROVIDER (`server/discover/browse.ts`).
const ROW_PROVIDER: Record<string, string> = {
  popular: 'anilist',
  fresh: 'anilist',
  'novel-trending': 'anilist',
  'novel-fresh': 'anilist',
  'ebook-trending': 'openlibrary',
  'comic-recent': 'comicvine',
  'audio-bestsellers': 'nyt',
  'audio-librivox': 'librivox',
  'audio-itunes-top': 'itunes',
  'suwayomi-popular': 'suwayomi',
  'suwayomi-latest': 'suwayomi',
};

/** The provider a browse row comes from (manga trending follows its meta line). */
export function rowProvider(row: Pick<BrowseRow, 'id' | 'meta'>): string | null {
  if (row.id === 'trending') return row.meta.startsWith('MyAnimeList') ? 'mal' : 'anilist';
  return ROW_PROVIDER[row.id] ?? null;
}

/**
 * Why a row is empty: the provider error behind it, or null when the row has
 * items or came back empty without an error (then it is simply hidden).
 */
export function rowFailure(
  row: Pick<BrowseRow, 'id' | 'meta' | 'items'>,
  errors: readonly DiscoverProviderError[],
): DiscoverProviderError | null {
  if (row.items.length > 0) return null;
  const p = rowProvider(row);
  return errors.find((e) => e.provider === p) ?? null;
}

export type SourceFix = { provider?: MetaId | undefined };

export type SourceState = 'ready' | 'no-key' | 'error' | 'disabled';

export type SourceRow = {
  id: string;
  name: string;
  state: SourceState;
  /** Mono line under the name: the types served, or why it needs attention. */
  note: string;
  types: readonly ContentType[];
  /** Where an admin fixes it: the Metadata sources page, with this source open. */
  fix: SourceFix | null;
};

const KEY_SOURCES = new Set(['comicvine', 'mal', 'novelupdates', 'googlebooks', 'nyt']);
const META_IDS = new Set<string>(META_SOURCES.map((m) => m.id));

/** The sources that need a key (or FlareSolverr) open on the Metadata sources page. */
const keyFix = (id: string): SourceFix | null =>
  KEY_SOURCES.has(id) ? { provider: id as MetaId } : null;

function typesNote(types: readonly ContentType[]): string {
  return types.map((t) => TYPE_TAB[t]).join(', ');
}

/**
 * Metadata source rows for the sources sheet. A source turned off in Search
 * providers is `disabled`; an unconfigured one needs a key (NovelUpdates needs
 * FlareSolverr); one that failed on the current browse is `error` (the server
 * has no health endpoint, so "down" is what the last request saw). Providers
 * that failed but are not listed sources (Google Books, Apple Books, ...) get
 * their own error rows.
 */
export function sourceRows(
  sources: readonly DiscoverSource[] | undefined,
  errors: readonly DiscoverProviderError[],
): SourceRow[] {
  const rows: SourceRow[] = (sources ?? []).map((s) => {
    const mapped = (s.contentTypes ?? []).map(apiType).filter((x): x is ContentType => x !== null);
    const types = mapped.length > 0 ? mapped : (PROVIDER_TYPES[s.id] ?? []);
    const err = errors.find((e) => e.provider === s.id);
    if (s.enabled === false) {
      return {
        id: s.id,
        name: s.label,
        state: 'disabled',
        note: 'Turned off in Metadata sources',
        types,
        fix: { provider: META_IDS.has(s.id) ? (s.id as MetaId) : undefined },
      };
    }
    if (!s.configured) {
      return {
        id: s.id,
        name: s.label,
        state: 'no-key',
        note: s.id === 'novelupdates' ? 'Needs FlareSolverr' : 'Needs an API key',
        types,
        fix: keyFix(s.id),
      };
    }
    if (err) {
      return {
        id: s.id,
        name: s.label,
        state: 'error',
        note: err.message,
        types,
        fix: keyFix(s.id),
      };
    }
    return { id: s.id, name: s.label, state: 'ready', note: typesNote(types), types, fix: null };
  });
  const listed = new Set(rows.map((r) => r.id));
  for (const e of errors) {
    if (listed.has(e.provider)) continue;
    listed.add(e.provider);
    const t = apiType(e.contentType);
    rows.push({
      id: e.provider,
      name: providerName(e.provider),
      state: 'error',
      note: e.message,
      types: t ? [t] : [],
      fix: keyFix(e.provider),
    });
  }
  return rows;
}

/** Sources that need attention (missing key or down); turned-off ones do not count. */
export function attentionCount(rows: readonly SourceRow[]): number {
  return rows.filter((r) => r.state === 'no-key' || r.state === 'error').length;
}

/** Ready sources serving `type` (all types when 'all'). */
export function readySourcesFor(
  rows: readonly SourceRow[],
  type: ContentType | 'all',
): SourceRow[] {
  return rows.filter((r) => r.state === 'ready' && (type === 'all' || r.types.includes(type)));
}

export type ProviderOption = { id: string; name: string; reason: string | null };

/**
 * Provider filter options for a type: every metadata provider serving it (web
 * ProviderPicker). One that is off, needs a key or is down is listed with the
 * reason it cannot be picked. `suwayomi`: the sources reply carried the
 * Suwayomi block (admin, configured) and the app is online.
 */
export function providerOptions(
  rows: readonly SourceRow[],
  type: ContentType,
  suwayomi = false,
): ProviderOption[] {
  const metadata = rows
    .filter((r) => PROVIDER_TYPES[r.id]?.includes(type))
    .map((r) => ({
      id: r.id,
      name: r.name,
      reason:
        r.state === 'ready'
          ? null
          : r.state === 'disabled'
            ? 'off'
            : r.state === 'no-key'
              ? 'needs key'
              : 'down',
    }));
  // Suwayomi (admin, configured, online) comes last, for manga and comics only.
  return suwayomi && (type === 'manga' || type === 'comic')
    ? [...metadata, { id: 'suwayomi', name: 'Suwayomi', reason: null }]
    : metadata;
}

/** Is ComicVine configured? Unknown (sources not loaded) counts as yes. */
export function comicVineReady(sources: readonly DiscoverSource[] | undefined): boolean {
  const cv = sources?.find((s) => s.id === 'comicvine');
  return cv ? cv.configured : true;
}

// ---- Add options ---------------------------------------------------------

/** Types whose add body takes a folder and a monitoring choice. */
export function hasFolderAndMonitoring(type: ContentType): boolean {
  return type === 'manga' || type === 'comic' || type === 'novel';
}

export const MONITORING_OPTIONS: readonly { value: Monitoring; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'missing', label: 'Missing only' },
  { value: 'future', label: 'Future only' },
  { value: 'none', label: 'None' },
];

export function monitoringLabel(m: Monitoring): string {
  return MONITORING_OPTIONS.find((o) => o.value === m)?.label ?? m;
}

const SLUG = /^[a-z0-9-]+$/;

/** A NovelUpdates slug is valid when empty (optional) or lowercase-hyphenated. */
export function isValidSlug(slug: string): boolean {
  const s = slug.trim();
  return s === '' || SLUG.test(s);
}

/**
 * Prefill only a slug a provider gave us (`nu:<slug>`, or a NovelUpdates hit
 * merged into an AniList result); never guess one.
 */
export function initialSlug(
  sourceId: string,
  sources?: { novelupdates?: string | null | undefined } | null,
): string {
  if (sourceId.startsWith('nu:')) return sourceId.slice(3);
  return sources?.novelupdates ?? '';
}

/** The server's default folder for a type, as a hint (it owns the real value). */
export function defaultFolderHint(type: ContentType, title: string): string {
  const dir =
    type === 'manga' || type === 'comic' ? 'comics' : type === 'audio' ? 'audiobooks' : 'books';
  return `${dir}/${title.replace(/[/\\:*?"<>|]/g, ' ').trim() || 'Untitled'}`;
}

/** Stable key of a Discover result across shelves, See all and Search. */
export function resultKey(r: { contentType: ContentType; sourceId: string }): string {
  return `${r.contentType}:${r.sourceId}`;
}

/**
 * Card columns for a results grid `width` wide on tablets (design: auto-fill
 * with a 176 minimum card; the grids here use a 12 gap), at least two.
 */
export function gridColumns(width: number, min = 176, gap = 12): number {
  return Math.max(2, Math.floor((width + gap) / (min + gap)));
}

/** Target card width for a phone turned to landscape. */
export const PHONE_SHELF_CARD = 110;

/**
 * Columns of a phone's "see all" grid: 3 in portrait, as many cards of about
 * `PHONE_SHELF_CARD` as fit in landscape (never fewer than 3).
 */
export function phoneShelfColumns(
  windowWidth: number,
  windowHeight: number,
  contentWidth: number,
  gap = 12,
): number {
  if (!(windowWidth > windowHeight) || !(contentWidth > 0)) return 3;
  return Math.max(3, Math.floor((contentWidth + gap) / (PHONE_SHELF_CARD + gap)));
}
