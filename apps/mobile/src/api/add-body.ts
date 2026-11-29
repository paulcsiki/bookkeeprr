import type { ContentType } from '@/api/schemas';
import type { DiscoverResultSources, DiscoverResultStatus } from '@/api/hooks/useDiscoverSearch';

/** The fields a discover/search result needs to build an add request. */
export type AddBodyInput = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  author?: string | null;
  year?: number | null;
  isbn?: string | null;
  coverUrl?: string | null;
  /** Cross-linked provider ids (AniList, MAL, MangaDex, NovelUpdates, ...). */
  sources?: DiscoverResultSources | null;
  /** MyAnimeList id for manga, when the result carries one. */
  malId?: number | null;
  /** Publication status, when the provider reports one. */
  status?: DiscoverResultStatus | null;
  /** Book blurb from the search result (ebooks and audiobooks store it). */
  description?: string | null;
};

/** A result that can't be turned into an add request; the message is user copy. */
export class AddBodyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AddBodyError';
  }
}

export type Monitoring = 'all' | 'missing' | 'future' | 'none';

/**
 * Add options chosen in the Discover detail sheet. Every field is optional:
 * omitted ones keep the quick-add defaults (server-derived folder, `auto`
 * monitoring, volume tracking, no NovelUpdates slug).
 */
export type AddOptions = {
  /** Series folder. Only manga, comic and light novel bodies accept it. */
  rootPath?: string | null;
  monitoring?: Monitoring;
  /** Manga only: track by volumes or by chapters. */
  granularity?: 'volume' | 'chapter';
  /** Light novel only (lowercase letters, digits, hyphens). */
  novelUpdatesSlug?: string | null;
  /**
   * Ebook and audiobook only: the collection the new title joins (admin only
   * on the server; it moves the title there). Other content types never send it.
   */
  bookSeriesId?: number | null;
};

/**
 * What quick add's `auto` monitoring most likely resolves to, for the "Added"
 * toast when the reply does not say: single books only have All / None, and a
 * finished or cancelled series never gets new releases, so both are `all`;
 * everything else is `future`. The request itself sends `auto` and the server
 * decides (it also knows the volume count, which Discover results lack).
 */
export function quickAddMonitoring(
  item: Pick<AddBodyInput, 'contentType' | 'status'>,
): 'all' | 'future' {
  if (item.contentType === 'ebook' || item.contentType === 'audio') return 'all';
  return item.status === 'finished' || item.status === 'cancelled' ? 'all' : 'future';
}

function numericId(sourceId: string): number | null {
  return /^\d+$/.test(sourceId) ? Number(sourceId) : null;
}

/**
 * Build a `POST /api/series` body from a discover/search result, mirroring the
 * web quick-add. The server accepts a content-type-specific shape; ids are taken
 * from `sourceId` (an AniList/ComicVine numeric id, an `nu:<slug>`/`mal:<id>`
 * prefix, an OpenLibrary olid, or an Audible ASIN). Root path + most metadata
 * are derived/hydrated server-side. Monitoring is the caller's explicit choice,
 * else `auto` (resolved by the server from the status and volume count).
 *
 * @param groupId  Optional group to place the series in. Omitted (not sent) when
 *                 null so the server keeps the series at Library root.
 */
export function buildAddBody(
  item: AddBodyInput,
  qualityProfileId: number,
  groupId: number | null = null,
  options: AddOptions = {},
): Record<string, unknown> {
  const groupSpread = groupId != null ? { groupId } : {};
  const monitoring: Monitoring | 'auto' = options.monitoring ?? 'auto';
  const src = item.sources ?? {};
  const cover = item.coverUrl ?? null;
  const root = options.rootPath?.trim();
  const rootSpread = root ? { rootPath: root } : {};
  const joinSpread = options.bookSeriesId != null ? { bookSeriesId: options.bookSeriesId } : {};

  switch (item.contentType) {
    case 'manga': {
      // AniList-only, cross-linked (AniList + MAL / MangaDex), MAL-only
      // (`mal:<id>`) or MangaDex-only (`mdex:<uuid>`): carry every id present.
      const malPrefixed = item.sourceId.startsWith('mal:')
        ? numericId(item.sourceId.slice(4))
        : null;
      const anilistId = src.anilist ?? numericId(item.sourceId);
      const malId = item.malId ?? src.mal ?? malPrefixed;
      const mangadexId =
        src.mangadex ?? (item.sourceId.startsWith('mdex:') ? item.sourceId.slice(5) : null);
      return {
        contentType: 'manga',
        ...(anilistId != null ? { anilistId } : {}),
        ...(malId != null ? { malId } : {}),
        ...(mangadexId ? { mangadexId } : {}),
        titleEnglish: item.title,
        coverUrl: cover,
        status: item.status ?? 'releasing',
        qualityProfileId,
        monitoring,
        ...(options.granularity ? { granularity: options.granularity } : {}),
        ...rootSpread,
        ...groupSpread,
      };
    }
    case 'comic': {
      // Never send `comicvineId: null` (a non-numeric id turns into NaN, which
      // JSON sends as null and the server rejects with a raw 400).
      const comicvineId = src.comicvine ?? numericId(item.sourceId);
      if (comicvineId == null) throw new AddBodyError("This result can't be added as a comic.");
      return {
        contentType: 'comic',
        comicvineId,
        titleEnglish: item.title,
        ...(item.author ? { publisher: item.author } : {}),
        ...(item.year != null ? { startYear: item.year } : {}),
        coverUrl: cover,
        qualityProfileId,
        monitoring,
        ...rootSpread,
        ...groupSpread,
      };
    }
    case 'novel': {
      const fromId = item.sourceId.startsWith('nu:') ? item.sourceId.slice(3) : null;
      // A NovelUpdates result is its slug. Otherwise the slug from Add options
      // (when the sheet sent one, even cleared) wins over a merged result's.
      const nu =
        fromId ??
        (options.novelUpdatesSlug !== undefined
          ? options.novelUpdatesSlug?.trim() || null
          : (src.novelupdates ?? null));
      const anilistId = src.anilist ?? numericId(item.sourceId);
      return {
        contentType: 'light_novel',
        ...(anilistId != null ? { anilistId } : {}),
        ...(nu ? { novelUpdatesSlug: nu } : {}),
        titleEnglish: item.title,
        // A NovelUpdates-only add that fails to scrape keeps the author.
        ...(item.author ? { author: item.author } : {}),
        coverUrl: cover,
        qualityProfileId,
        monitoring,
        ...rootSpread,
        ...groupSpread,
      };
    }
    case 'ebook':
      return {
        contentType: 'ebook',
        flow: 'single',
        olid: src.openlibrary ?? item.sourceId,
        ...(item.isbn ? { isbn: item.isbn } : {}),
        ...(item.author ? { author: item.author } : {}),
        title: item.title,
        ...(item.year != null ? { year: item.year } : {}),
        coverUrl: cover,
        ...(item.description ? { description: item.description } : {}),
        qualityProfileId,
        monitoring,
        ...groupSpread,
        ...joinSpread,
      };
    case 'audio': {
      // iTunes/NYT/LibriVox tiles carry no Audible ASIN — add title-keyed.
      const asin =
        src.audnex ?? (/^(itunes|nyt|librivox):/.test(item.sourceId) ? null : item.sourceId);
      return {
        contentType: 'audiobook',
        ...(asin ? { asin } : {}),
        title: item.title,
        ...(item.author ? { author: item.author } : {}),
        ...(item.year != null ? { year: item.year } : {}),
        coverUrl: cover,
        ...(item.description ? { description: item.description } : {}),
        qualityProfileId,
        monitoring,
        ...groupSpread,
        ...joinSpread,
      };
    }
  }
}
