import type { ContentType } from '@/server/content-type';
import { searchNovelCached } from '@/server/integrations/anilist/cache';
import { searchMangaMerged } from '@/server/discover/manga-search';
import { searchMangaByTitle, searchMangaDex } from '@/server/integrations/mangadex/client';
import { capPerContentType, dedupeResults } from '@/server/discover/merge';
import {
  unconfiguredProviders,
  type NotConfiguredProvider,
} from '@/server/discover/not-configured';
import { comicVineApiKeySetting, isComicVineConfigured } from '@/server/db/settings/comicvine';
import { searchVolumes, ComicVineError } from '@/server/integrations/comicvine';
import { searchBooks, OpenLibraryError } from '@/server/integrations/openlibrary';
import { searchVolumes as searchGoogleBooksVolumes } from '@/server/integrations/googlebooks';
import { googleBooksApiKeySetting } from '@/server/db/settings/googlebooks';
import { searchAudiobooks, AudnexError } from '@/server/integrations/audnex';
import { searchAudiobooks as searchITunesAudiobooks } from '@/server/integrations/itunes';
import { searchNovelUpdates } from '@/server/integrations/novelupdates';
import { formatDetail } from '@/server/discover/format-detail';
import { findInLib } from '@/server/discover/in-lib';
import { normalizeTitle } from '@/server/discover/merge';
import type { SearchProviders } from '@/server/db/settings/search-providers';
import { ProviderErrorCollector, type DiscoverProviderError } from './provider-errors';

export type { DiscoverProviderError } from './provider-errors';

export type SeriesStatus = 'releasing' | 'finished' | 'hiatus' | 'cancelled';

/** Normalises a provider status string (AniList, MAL, MangaDex) to ours. */
export function normalizeStatus(raw: string | null | undefined): SeriesStatus | null {
  if (!raw) return null;
  const s = raw.toLowerCase();
  if (s === 'finished' || s === 'completed' || s === 'complete') return 'finished';
  if (s === 'releasing' || s === 'ongoing' || s === 'publishing') return 'releasing';
  if (s === 'hiatus' || s === 'on_hiatus') return 'hiatus';
  if (s === 'cancelled' || s === 'discontinued') return 'cancelled';
  return null;
}

export type DiscoverResult = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  year?: number | null;
  author?: string | null;
  isbn?: string | null;
  coverUrl?: string | null;
  /**
   * Long-form synopsis when the provider supplies one. Forwarded into the
   * `/api/series` add body by quick-add so the library page is not blank while
   * the per-type hydrate job backfills the rest. Optional/additive — most
   * search tiers (e.g. OpenLibrary docs) don't carry a synopsis, in which case
   * the content-type hydrate job fills `series.description`.
   */
  description?: string | null;
  source: string;
  detail: string | null;
  inLib: boolean;
  /**
   * Publication status when the provider reports one (AniList, MyAnimeList,
   * MangaDex): drives quick add's default monitoring. Additive/optional.
   */
  status?: SeriesStatus | null;
  /** Library series this result already is (title + content type match), else null. */
  inLibSeriesId?: number | null;
  /**
   * MyAnimeList id for manga results, when known. null for AniList-only manga and
   * for non-manga results. Mirrors `sources.mal` and is the canonical field the
   * Add flow reads to persist the cross-link. Additive/optional.
   */
  malId?: number | null;
  /** Provider IDs this result is cross-linked to, when known. Additive/optional. */
  sources?: {
    anilist?: number;
    mangadex?: string;
    mal?: number;
    comicvine?: number;
    openlibrary?: string;
    audnex?: string;
    /** NovelUpdates series slug, when this novel is sourced from / cross-linked to NU. */
    novelupdates?: string;
  };
  /** Present on Suwayomi results (`source: 'suwayomi'`); drives the Add-from-source flow. */
  suwayomi?: {
    sourceId: string;
    sourceName: string;
    lang: string;
    mangaId: number;
    url: string;
    realUrl: string | null;
    genres: string[];
    status: string | null;
  };
};

// ---------------------------------------------------------------------------
// Per-type helpers — also used in single-type path.
// ---------------------------------------------------------------------------

/** Cap on MangaDex cross-link lookups per manga search — bounds latency against
 *  MangaDex's ~5/sec rate limit. */
const MANGADEX_CROSSLINK_CAP = 8;

/**
 * The provider a thrown manga-search error belongs to. MAL failures never
 * throw (they are reported through `onMalError`), so a throw is AniList's, or
 * MangaDex's on the MangaDex-only path.
 */
function mangaPrimary(providers: SearchProviders): string {
  return providers.anilist ? 'anilist' : providers.mal ? 'mal' : 'mangadex';
}

async function searchManga(
  q: string,
  providers: SearchProviders,
  sink: ProviderErrorCollector,
): Promise<DiscoverResult[]> {
  // All three manga sources off → nothing to query.
  if (!providers.anilist && !providers.mal && !providers.mangadex) return [];
  // MangaDex alone: it is otherwise only a completion fallback and cross-link
  // for AniList, so search it directly.
  if (!providers.anilist && !providers.mal) return searchMangaDexOnly(q);
  // Merged AniList (+MangaDex completion fallback) and MyAnimeList hits. MAL is
  // best-effort and never blocks AniList — see searchMangaMerged — but its
  // failure is still reported so the UI can name it.
  const hits = await searchMangaMerged(
    q,
    {
      anilist: providers.anilist,
      mal: providers.mal,
      mangadex: providers.mangadex,
    },
    { onMalError: (err) => sink.add('mal', 'manga', err) },
  );
  const results: DiscoverResult[] = hits.map((h) => {
    // AniList is the display/source primary when present; MAL-only hits report
    // `mal` as their source and a `mal:<id>` sourceId (AniList id is absent).
    const primary = h.anilistId != null ? 'anilist' : 'mal';
    const sources: NonNullable<DiscoverResult['sources']> = {};
    if (h.anilistId != null) sources.anilist = h.anilistId;
    if (h.malId != null) sources.mal = h.malId;
    return {
      contentType: 'manga' as const,
      sourceId: h.anilistId != null ? String(h.anilistId) : `mal:${h.malId}`,
      title: h.titleEnglish ?? h.titleRomaji ?? h.titleNative ?? '',
      year: h.year,
      author: null,
      coverUrl: h.coverUrl,
      source: primary,
      detail: formatDetail('manga', { year: h.year, status: h.status }),
      status: normalizeStatus(h.status),
      inLib: false,
      inLibSeriesId: null, // populated later by enrichWithInLib
      malId: h.malId,
      sources,
    };
  });

  // Best-effort cross-link to MangaDex for the top AniList-backed hits only.
  // Failures/no-match leave sources.mangadex undefined — this never throws.
  // Skipped entirely when MangaDex is toggled off.
  if (!providers.mangadex) return results;
  const settled = await Promise.allSettled(
    results.slice(0, MANGADEX_CROSSLINK_CAP).map((r, i) => {
      const h = hits[i]!;
      if (h.anilistId == null) return Promise.resolve(null); // MAL-only — skip MangaDex
      const bestTitle = h.titleEnglish ?? h.titleRomaji ?? h.titleNative;
      if (!bestTitle) return Promise.resolve(null);
      return searchMangaByTitle(bestTitle);
    }),
  );
  settled.forEach((outcome, i) => {
    if (outcome.status === 'fulfilled' && outcome.value) {
      results[i]!.sources = { ...results[i]!.sources, mangadex: outcome.value.mangadexId };
    }
  });

  return results;
}

/**
 * MangaDex-only manga search. Results carry the AniList / MAL ids MangaDex
 * links to, so an add still hydrates from them; a hit with neither is added
 * with just its MangaDex id.
 */
async function searchMangaDexOnly(q: string): Promise<DiscoverResult[]> {
  const hits = await searchMangaDex(q);
  return hits.map((h) => {
    const sources: NonNullable<DiscoverResult['sources']> = { mangadex: h.mangadexId };
    if (h.anilistId != null) sources.anilist = h.anilistId;
    if (h.malId != null) sources.mal = h.malId;
    return {
      contentType: 'manga' as const,
      sourceId: `mdex:${h.mangadexId}`,
      title: h.title,
      year: h.year,
      author: null,
      coverUrl: h.coverUrl,
      description: h.description,
      source: 'mangadex',
      detail: formatDetail('manga', { year: h.year, status: h.status }),
      status: normalizeStatus(h.status),
      inLib: false,
      inLibSeriesId: null,
      malId: h.malId,
      sources,
    };
  });
}

async function searchNovel(q: string): Promise<DiscoverResult[]> {
  const hits = await searchNovelCached(q);
  return hits.map((h) => ({
    contentType: 'light_novel' as const,
    sourceId: String(h.anilistId),
    title: h.titleEnglish ?? h.titleRomaji ?? h.titleNative ?? '',
    year: h.startYear,
    author: h.author ?? null,
    coverUrl: h.coverUrl,
    source: 'anilist',
    detail: formatDetail('light_novel', { year: h.startYear }),
    status: normalizeStatus(h.status),
    inLib: false,
    inLibSeriesId: null,
    sources: { anilist: h.anilistId },
  }));
}

/** Maps NovelUpdates search hits into light-novel DiscoverResults. */
async function searchNovelsNU(q: string): Promise<DiscoverResult[]> {
  const hits = await searchNovelUpdates(q);
  return hits.map((h) => ({
    contentType: 'light_novel' as const,
    source: 'novelupdates',
    sourceId: `nu:${h.slug}`,
    title: h.title,
    year: h.year,
    author: null,
    coverUrl: h.coverUrl,
    detail: formatDetail('light_novel', { year: h.year }),
    inLib: false,
    inLibSeriesId: null,
    sources: { novelupdates: h.slug },
  }));
}

/**
 * Merges AniList-NOVEL and NovelUpdates light-novel results, deduped by
 * normalized title. When a title exists in both, the AniList result is kept and
 * `sources.novelupdates` is grafted on (so the created series still gets NU
 * chapter sync). NU-only titles pass through as their own standalone results.
 * AniList result order is preserved; NU-only results are appended.
 */
function mergeNovelResults(anilist: DiscoverResult[], nu: DiscoverResult[]): DiscoverResult[] {
  const byTitle = new Map<string, number>();
  const out: DiscoverResult[] = anilist.map((r) => ({ ...r }));
  out.forEach((r, i) => byTitle.set(normalizeTitle(r.title), i));

  for (const n of nu) {
    const key = normalizeTitle(n.title);
    const idx = byTitle.get(key);
    const slug = n.sources?.novelupdates;
    if (idx !== undefined && slug != null) {
      // Same title on both — keep AniList, graft the NU slug.
      out[idx] = { ...out[idx]!, sources: { ...out[idx]!.sources, novelupdates: slug } };
    } else if (idx === undefined) {
      byTitle.set(key, out.length);
      out.push(n);
    }
  }
  return out;
}

/** Cap title→cover lookups per search so enrichment can't dominate latency. */
const NOVEL_COVER_ENRICH_CAP = 10;

/**
 * Best-effort cover art for novel results that have none (NovelUpdates-only
 * titles with no NU image). Looks each up on OpenLibrary by title — an extra
 * source beyond NU/AniList — and only accepts a hit whose title loosely matches,
 * so we never paste a wrong book's cover on. Runs in parallel, capped, and never
 * throws; coverless results just keep their tinted fallback.
 */
async function enrichNovelCovers(results: DiscoverResult[]): Promise<DiscoverResult[]> {
  const gaps = results.filter((r) => !r.coverUrl).slice(0, NOVEL_COVER_ENRICH_CAP);
  if (gaps.length === 0) return results;
  const found = new Map<string, string>();
  await Promise.allSettled(
    gaps.map(async (r) => {
      const want = normalizeTitle(r.title);
      try {
        const hits = await searchBooks(r.title);
        const match = hits.find((h) => {
          if (!h.coverUrl) return false;
          const got = normalizeTitle(h.title);
          return got.length > 0 && (got.includes(want) || want.includes(got));
        });
        if (match?.coverUrl) found.set(r.sourceId, match.coverUrl);
      } catch {
        /* best-effort — leave the fallback */
      }
    }),
  );
  if (found.size === 0) return results;
  return results.map((r) =>
    !r.coverUrl && found.has(r.sourceId) ? { ...r, coverUrl: found.get(r.sourceId)! } : r,
  );
}

async function searchComics(q: string): Promise<DiscoverResult[]> {
  const apiKey = await comicVineApiKeySetting.get();
  if (!isComicVineConfigured(apiKey)) return [];
  const hits = await searchVolumes(apiKey, q);
  return hits.map((h) => ({
    contentType: 'comic' as const,
    sourceId: String(h.comicvineId),
    title: h.name,
    year: h.startYear,
    author: h.publisher,
    coverUrl: h.coverUrl,
    source: 'comicvine',
    detail: formatDetail('comic', { year: h.startYear, volumeCount: h.issueCount }),
    inLib: false,
    inLibSeriesId: null,
    sources: { comicvine: h.comicvineId },
  }));
}

/**
 * Dual-source ebook search: OpenLibrary (primary) + Google Books (fallback/
 * supplement). Settles both in parallel so a hung/unreachable OL never zeroes
 * out results — Google Books fills the gap when an API key is configured.
 * Google Books is skipped entirely when no key is set (keyless quota causes
 * HTTP 429 from the production cluster). Errors from either source are
 * returned so callers can surface them to the UI; the function never throws.
 */
async function searchEbooks(
  q: string,
): Promise<{ results: DiscoverResult[]; errors: Record<string, string> }> {
  const apiKey = await googleBooksApiKeySetting.get();
  const gbEnabled = apiKey.length > 0;

  const [olOut, gbOut] = await Promise.allSettled([
    searchBooks(q),
    gbEnabled ? searchGoogleBooksVolumes(q, apiKey) : Promise.resolve(null),
  ]);

  const errors: Record<string, string> = {};

  const olHits = olOut.status === 'fulfilled' ? olOut.value : [];
  if (olOut.status === 'rejected') {
    const err = olOut.reason as unknown;
    errors['openlibrary'] = err instanceof Error ? err.message : String(err);
  }

  const gbHits = gbOut.status === 'fulfilled' ? (gbOut.value ?? []) : [];
  if (gbOut.status === 'rejected') {
    const err = gbOut.reason as unknown;
    errors['googlebooks'] = err instanceof Error ? err.message : String(err);
  }

  const olResults: DiscoverResult[] = olHits.map((h) => ({
    contentType: 'ebook' as const,
    sourceId: h.olid,
    title: h.title,
    year: h.firstPublishYear,
    author: h.author,
    isbn: h.isbn,
    coverUrl: h.coverUrl,
    source: 'openlibrary',
    detail: formatDetail('ebook', { year: h.firstPublishYear }),
    inLib: false,
    inLibSeriesId: null,
    sources: { openlibrary: h.olid },
  }));

  const gbResults: DiscoverResult[] = gbHits.map((h) => ({
    contentType: 'ebook' as const,
    sourceId: `gb:${h.gbid}`,
    title: h.title,
    year: h.year,
    author: h.author,
    isbn: h.isbn,
    coverUrl: h.coverUrl,
    source: 'googlebooks',
    detail: formatDetail('ebook', { year: h.year }),
    inLib: false,
    inLibSeriesId: null,
  }));

  // Merge: OL wins on title collision (it has OLID/ISBN data); GB-only titles
  // are appended. Uses normalizeTitle for stable dedup (same logic as audio).
  const byTitle = new Map<string, number>();
  const out = olResults.map((r) => ({ ...r }));
  out.forEach((r, i) => byTitle.set(normalizeTitle(r.title), i));
  for (const gb of gbResults) {
    const key = normalizeTitle(gb.title);
    const idx = byTitle.get(key);
    if (idx === undefined) {
      byTitle.set(key, out.length);
      out.push(gb);
    } else if (!out[idx]!.coverUrl && gb.coverUrl) {
      // OL hit lacks cover — graft GB cover art.
      out[idx] = { ...out[idx]!, coverUrl: gb.coverUrl };
    }
  }

  return { results: out, errors };
}

async function searchAudio(q: string, sink: ProviderErrorCollector): Promise<DiscoverResult[]> {
  // Two audiobook sources: Audnex (Audible metadata, ASIN-keyed) and iTunes
  // (Apple's keyless catalog — broader commercial coverage + reliable cover art,
  // catches titles Audnex misses like "Greenlights"). Settle both so one failing
  // never zeroes the other; each failure is reported by name.
  const [audnexOut, itunesOut] = await Promise.allSettled([
    searchAudiobooks(q),
    searchITunesAudiobooks(q),
  ]);
  if (audnexOut.status === 'rejected') sink.add('audnex', 'audiobook', audnexOut.reason);
  if (itunesOut.status === 'rejected') sink.add('itunes', 'audiobook', itunesOut.reason);
  const audnexHits = audnexOut.status === 'fulfilled' ? audnexOut.value : [];
  const itunesHits = itunesOut.status === 'fulfilled' ? itunesOut.value : [];

  const audnex: DiscoverResult[] = audnexHits.map((h) => ({
    contentType: 'audiobook' as const,
    sourceId: h.asin,
    title: h.title,
    year: h.releaseYear,
    author: h.author,
    coverUrl: h.coverUrl,
    source: 'audnex',
    detail: formatDetail('audiobook', {
      year: h.releaseYear,
      durationMs: h.runtimeMinutes != null ? h.runtimeMinutes * 60_000 : null,
    }),
    inLib: false,
    inLibSeriesId: null,
    sources: { audnex: h.asin },
  }));

  // iTunes tiles carry no ASIN — they resolve one at add time (see
  // audiobook-resolve `needsAsinResolution`), exactly like NYT/LibriVox tiles.
  const itunes: DiscoverResult[] = itunesHits.map((h) => ({
    contentType: 'audiobook' as const,
    sourceId: `itunes:${h.id}`,
    title: h.title,
    year: h.releaseYear,
    author: h.author,
    coverUrl: h.coverUrl,
    source: 'itunes',
    detail: formatDetail('audiobook', { year: h.releaseYear }),
    inLib: false,
    inLibSeriesId: null,
  }));

  // Audnex wins on title (it has ASIN/narrator/runtime); graft an iTunes cover
  // when Audnex lacks one, then append iTunes-only titles.
  const byTitle = new Map<string, number>();
  const out = audnex.map((r) => ({ ...r }));
  out.forEach((r, i) => byTitle.set(normalizeTitle(r.title), i));
  for (const it of itunes) {
    const key = normalizeTitle(it.title);
    const idx = byTitle.get(key);
    if (idx === undefined) {
      byTitle.set(key, out.length);
      out.push(it);
    } else if (!out[idx]!.coverUrl && it.coverUrl) {
      out[idx] = { ...out[idx]!, coverUrl: it.coverUrl };
    }
  }
  return out;
}

/** Batch-populates the inLib flag on a set of results. */
async function enrichWithInLib(results: DiscoverResult[]): Promise<DiscoverResult[]> {
  if (results.length === 0) return results;
  const inLibSet = await findInLib(
    results.map((r) => ({ title: r.title, contentType: r.contentType })),
  );
  return results.map((r) => {
    const inLibSeriesId = inLibSet.get(`${r.contentType}::${r.title.toLowerCase().trim()}`) ?? null;
    return { ...r, inLib: inLibSeriesId !== null, inLibSeriesId };
  });
}

// ---------------------------------------------------------------------------
// Single-type path — returns results + optional error string.
// ---------------------------------------------------------------------------

async function searchSingleType(
  q: string,
  contentType: ContentType,
  providers: SearchProviders,
  sink: ProviderErrorCollector,
): Promise<{ results: DiscoverResult[]; error?: string }> {
  // Light novels merge two providers (AniList + NovelUpdates). Settle them
  // independently so a NU failure (403/429/timeout) never zeroes the AniList
  // results — the NU error is recorded separately. Disabled providers are
  // skipped (resolved as []) so their fns are never reached.
  if (contentType === 'light_novel') {
    const [aniOut, nuOut] = await Promise.allSettled([
      providers.anilist ? searchNovel(q) : Promise.resolve<DiscoverResult[]>([]),
      providers.novelupdates ? searchNovelsNU(q) : Promise.resolve<DiscoverResult[]>([]),
    ]);
    const anilist = aniOut.status === 'fulfilled' ? aniOut.value : [];
    const nu = nuOut.status === 'fulfilled' ? nuOut.value : [];
    const results = await enrichNovelCovers(mergeNovelResults(anilist, nu));
    if (aniOut.status === 'rejected') sink.add('anilist', 'light_novel', aniOut.reason);
    if (nuOut.status === 'rejected') sink.add('novelupdates', 'light_novel', nuOut.reason);
    // The legacy `errors` map carries only an AniList (primary) failure - a
    // NU-only failure is reported through providerErrors alone.
    if (aniOut.status === 'rejected') {
      const err = aniOut.reason as unknown;
      return { results, error: err instanceof Error ? err.message : String(err) };
    }
    return { results };
  }
  // Ebook search is dual-source (OL + GB) — it never throws, returns its own
  // error map so individual source outages surface to the UI without zeroing all results.
  if (contentType === 'ebook') {
    if (!providers.openlibrary) return { results: [] };
    const { results, errors } = await searchEbooks(q);
    for (const [provider, message] of Object.entries(errors)) {
      sink.add(provider, 'ebook', message);
    }
    // Surface the first error (if any) — OL takes priority since it's the primary source.
    const errorMsg = errors['openlibrary'] ?? errors['googlebooks'];
    return { results, ...(errorMsg ? { error: errorMsg } : {}) };
  }

  const run = (): Promise<DiscoverResult[]> => {
    switch (contentType) {
      case 'manga':
        return searchManga(q, providers, sink);
      case 'comic':
        return providers.comicvine ? searchComics(q) : Promise.resolve([]);
      case 'audiobook':
        return providers.audnex ? searchAudio(q, sink) : Promise.resolve([]);
    }
  };
  try {
    const results = await run();
    if (results.length === 0 && contentType === 'comic' && providers.comicvine) {
      // Could be unconfigured — surface a hint
      const apiKey = await comicVineApiKeySetting.get();
      if (!isComicVineConfigured(apiKey)) {
        // Not an outage: reported through `notConfigured` (see searchDiscover).
        return { results, error: 'comicvine not configured' };
      }
    }
    return { results };
  } catch (err) {
    const provider =
      contentType === 'manga'
        ? mangaPrimary(providers)
        : contentType === 'comic'
          ? 'comicvine'
          : 'audnex';
    sink.add(provider, contentType, err);
    let message: string;
    if (
      err instanceof ComicVineError ||
      err instanceof OpenLibraryError ||
      err instanceof AudnexError
    ) {
      message = err.message;
    } else {
      message = err instanceof Error ? err.message : String(err);
    }
    return { results: [], error: message };
  }
}

// ---------------------------------------------------------------------------
// All-providers fan-out — parallel with per-provider error capture.
// ---------------------------------------------------------------------------

/** Rows kept per content type in an all-types search. */
const ALL_TYPES_PER_TYPE_CAP = 10;

async function searchAllProviders(
  q: string,
  providers: SearchProviders,
  sink: ProviderErrorCollector,
): Promise<{
  results: DiscoverResult[];
  errors: Record<string, string>;
}> {
  type Entry = {
    key: string;
    enabled: boolean;
    /** Provider + content type a rejection is reported under. */
    provider: string;
    contentType: ContentType;
    fn: () => Promise<DiscoverResult[]>;
  };
  // `searchManga` is gated internally on anilist/mal/mangadex — include it when
  // ANY of its sub-sources is on (it returns [] when all three are off).
  const mangaEnabled = providers.anilist || providers.mal || providers.mangadex;
  const allEntries: Entry[] = [
    {
      key: 'anilist-manga',
      enabled: mangaEnabled,
      provider: mangaPrimary(providers),
      contentType: 'manga',
      fn: () => searchManga(q, providers, sink),
    },
    {
      key: 'anilist-novel',
      enabled: providers.anilist,
      provider: 'anilist',
      contentType: 'light_novel',
      fn: () => searchNovel(q),
    },
    // NovelUpdates joins as its own provider — a failure (403/429/timeout) is
    // captured in `errors` and never breaks the rest of the fan-out. NU light-
    // novel hits sharing a normalized title with an AniList novel collapse via
    // dedupeResults (AniList kept, `sources.novelupdates` grafted on).
    {
      key: 'novelupdates',
      enabled: providers.novelupdates,
      provider: 'novelupdates',
      contentType: 'light_novel',
      fn: () => searchNovelsNU(q),
    },
    {
      key: 'comicvine',
      enabled: providers.comicvine,
      provider: 'comicvine',
      contentType: 'comic',
      fn: () => searchComics(q),
    },
    {
      key: 'audnex',
      enabled: providers.audnex,
      provider: 'audnex',
      contentType: 'audiobook',
      fn: () => searchAudio(q, sink),
    },
  ];
  const entries = allEntries.filter((e) => e.enabled);

  // Ebook search is dual-source — run it in the fan-out separately so its
  // per-source errors surface individually in the errors map.
  const ebookPromise = providers.openlibrary
    ? searchEbooks(q)
    : Promise.resolve({ results: [] as DiscoverResult[], errors: {} });

  const [settled, ebookOut] = await Promise.all([
    Promise.allSettled(entries.map((e) => e.fn())),
    ebookPromise,
  ]);

  const byKey: Record<string, DiscoverResult[]> = {};
  const errors: Record<string, string> = { ...ebookOut.errors };
  for (const [provider, message] of Object.entries(ebookOut.errors)) {
    sink.add(provider, 'ebook', message);
  }

  settled.forEach((outcome, i) => {
    const entry = entries[i]!;
    if (outcome.status === 'fulfilled') {
      byKey[entry.key] = outcome.value;
    } else {
      const err = outcome.reason as unknown;
      errors[entry.key] = err instanceof Error ? err.message : String(err);
      sink.add(entry.provider, entry.contentType, err);
    }
  });

  // Merge the two novel sources the SAME way the single-type path does — AniList
  // is the canonical winner and the NU slug is grafted on — so a novel returns an
  // identical shape whether searched via `all` or `light_novel`.
  const novels = await enrichNovelCovers(
    mergeNovelResults(byKey['anilist-novel'] ?? [], byKey['novelupdates'] ?? []),
  );
  const results: DiscoverResult[] = [
    ...(byKey['anilist-manga'] ?? []),
    ...novels,
    ...(byKey['comicvine'] ?? []),
    ...ebookOut.results,
    ...(byKey['audnex'] ?? []),
  ];

  // Cap per content type, not overall: a flat cap cut the later types (ebooks,
  // audiobooks) whenever manga alone filled it.
  return { results: capPerContentType(dedupeResults(results), ALL_TYPES_PER_TYPE_CAP), errors };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * `errors` is the legacy map (keyed by content type on a single-type search, by
 * fan-out entry on `all`; MAL / NovelUpdates / iTunes failures are absent).
 * `providerErrors` names every provider that failed, with its content type, so
 * clients can show a notice while keeping the other providers' results.
 */
export async function searchDiscover(
  q: string,
  contentType: ContentType | 'all',
  providers: SearchProviders,
): Promise<{
  results: DiscoverResult[];
  errors: Record<string, string>;
  providerErrors: DiscoverProviderError[];
  notConfigured: NotConfiguredProvider[];
}> {
  const sink = new ProviderErrorCollector();
  // Providers that are on but not set up are skipped and reported once, not as
  // an outage. NovelUpdates without FlareSolverr is skipped too: Cloudflare
  // blocks the direct fetch, so trying it only produces an error.
  const notConfigured = await unconfiguredProviders(contentType, providers);
  if (notConfigured.some((n) => n.provider === 'novelupdates')) {
    providers = { ...providers, novelupdates: false };
  }
  if (contentType !== 'all') {
    const { results: rawResults, error } = await searchSingleType(q, contentType, providers, sink);
    const results = await enrichWithInLib(rawResults);
    return {
      results,
      errors: error ? { [contentType]: error } : {},
      providerErrors: sink.list(),
      notConfigured,
    };
  }
  const { results: rawResults, errors } = await searchAllProviders(q, providers, sink);
  const results = await enrichWithInLib(rawResults);
  return { results, errors, providerErrors: sink.list(), notConfigured };
}
