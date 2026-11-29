import type { DiscoverResult } from '@/app/api/discover/search/route';

/**
 * Pure mapping from a unified discover result to a `POST /api/series` request
 * body for the "quick-add" path (no per-type configuration step).
 *
 * The body sends `monitoring: 'auto'` (the server resolves it, see {@link quickAddMonitoring} for the toast estimate) and the caller-supplied
 * `qualityProfileId`. It never carries a `rootPath`: the server derives it from
 * the content type's library directory (where imports place files).
 *
 * Throws a clear Error when the required provider identifier for the content
 * type is missing from the result (the dialog catches and surfaces this).
 *
 * `groupId` (the AddDialog's "Add into" selection) is included on every
 * content-type body when non-null; `null`/`undefined` means Library root and
 * the key is omitted entirely.
 */
/**
 * What quick add's `auto` monitoring will most likely resolve to, for the
 * "Added" toast only: a finished or cancelled series has no new releases to
 * wait for, so it monitors everything (`all`); a releasing or unknown series
 * watches for new units only (`future`). The request itself sends `auto` and the
 * server decides from the status and volume count it knows.
 */
export function quickAddMonitoring(result: Pick<DiscoverResult, 'status'>): 'all' | 'future' {
  return result.status === 'finished' || result.status === 'cancelled' ? 'all' : 'future';
}

export function buildSeriesBody(
  result: DiscoverResult,
  opts: { qualityProfileId: number; groupId?: number | null },
): Record<string, unknown> {
  const { qualityProfileId } = opts;
  const monitoring = 'auto';
  const group = opts.groupId != null ? { groupId: opts.groupId } : {};

  switch (result.contentType) {
    case 'manga': {
      // A manga result may be AniList-only, cross-linked (AniList + MAL), or
      // MAL-only. Carry whichever ids are present; only the AniList id falls back
      // to parsing the numeric sourceId (a MAL-only sourceId looks like
      // `mal:200` and must not be coerced into an anilistId).
      const anilistId =
        result.sources?.anilist ?? (result.malId == null ? parseIntOrNull(result.sourceId) : null);
      const malId = result.malId ?? result.sources?.mal ?? null;
      // A MangaDex-only result (no AniList / MAL link) is added by its MangaDex id.
      const mangadexId = result.sources?.mangadex ?? null;
      if (anilistId == null && malId == null && mangadexId == null) {
        throw new Error('Cannot quick-add manga: missing AniList, MyAnimeList or MangaDex id');
      }
      return {
        contentType: 'manga',
        // Omit anilistId entirely for MAL-only adds so the server routes to
        // mal_hydrate instead of metadata_hydrate.
        ...(anilistId != null ? { anilistId } : {}),
        ...(malId != null ? { malId } : {}),
        mangadexId,
        titleEnglish: result.title,
        coverUrl: result.coverUrl ?? null,
        status: result.status ?? 'releasing',
        qualityProfileId,
        monitoring,
        granularity: 'volume',
        ...group,
      };
    }

    case 'comic': {
      const comicvineId = result.sources?.comicvine ?? parseIntOrNull(result.sourceId);
      if (comicvineId == null) {
        throw new Error('Cannot quick-add comic: missing ComicVine id');
      }
      return {
        contentType: 'comic',
        comicvineId,
        titleEnglish: result.title,
        publisher: result.author ?? undefined,
        startYear: result.year ?? undefined,
        coverUrl: result.coverUrl ?? null,
        qualityProfileId,
        monitoring,
        ...group,
      };
    }

    case 'light_novel': {
      // A light novel is either AniList-anchored (numeric sourceId / sources.anilist)
      // or NovelUpdates-only (sourceId `nu:<slug>` / sources.novelupdates, no anilist).
      const nuSlug = result.sources?.novelupdates ?? null;
      // Don't coerce a `nu:<slug>` sourceId into an anilistId.
      const anilistId =
        result.sources?.anilist ?? (nuSlug == null ? parseIntOrNull(result.sourceId) : null);
      if (anilistId == null && nuSlug == null) {
        throw new Error('Cannot quick-add light novel: missing AniList id or NovelUpdates slug');
      }
      return {
        contentType: 'light_novel',
        ...(anilistId != null ? { anilistId } : {}),
        ...(nuSlug != null ? { novelUpdatesSlug: nuSlug } : {}),
        titleEnglish: result.title,
        author: result.author ?? undefined,
        coverUrl: result.coverUrl ?? undefined,
        qualityProfileId,
        monitoring,
        ...group,
      };
    }

    case 'ebook': {
      const olid = result.sources?.openlibrary ?? result.sourceId;
      if (!olid) {
        throw new Error('Cannot quick-add ebook: missing OpenLibrary id');
      }
      return {
        contentType: 'ebook',
        flow: 'single',
        olid,
        title: result.title,
        isbn: result.isbn ?? null,
        author: result.author ?? null,
        year: result.year ?? null,
        coverUrl: result.coverUrl ?? null,
        description: result.description ?? null,
        qualityProfileId,
        monitoring,
        ...group,
      };
    }

    case 'audiobook': {
      // Only a real Audible ASIN (never the iTunes/NYT/LibriVox sourceId). When
      // absent, the audiobook is added title-keyed — still grabbable via
      // indexers — so quick-add never fails just because Audible lacks the title.
      const asin = result.sources?.audnex ?? null;
      return {
        contentType: 'audiobook',
        ...(asin ? { asin } : {}),
        title: result.title,
        author: result.author ?? null,
        year: result.year ?? null,
        coverUrl: result.coverUrl ?? null,
        description: result.description ?? null,
        qualityProfileId,
        monitoring,
        ...group,
      };
    }
  }
}

function parseIntOrNull(s: string): number | null {
  const n = Number.parseInt(s, 10);
  return Number.isNaN(n) ? null : n;
}
