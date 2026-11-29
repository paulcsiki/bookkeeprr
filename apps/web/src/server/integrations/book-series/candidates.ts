/**
 * Book-series candidate discovery for the convert-to-collection flow.
 *
 * Two modes, one output shape (BookSeriesCandidate):
 * - candidatesFromSelection: run auto-detection across the selected titles and
 *   tally which saga they agree on (ranked by vote count).
 * - candidatesFromQuery (Task 4): free-text provider search for a saga by name.
 *
 * BEST-EFFORT CONTRACT: provider failures and timeouts contribute nothing, so
 * a partial outage shrinks the list. candidatesFromSelection never rejects.
 * candidatesFromQuery rejects with ProvidersUnavailableError only when EVERY
 * provider it asked failed (an empty list means they answered with nothing).
 */
import type { BookSeriesCandidate } from '@bookkeeprr/types';
import type { SeriesRow } from '@/server/db/schema';
import { detectBookSeries } from './detect';
import { logger } from '@/server/logger';
import { searchSeriesVolumes, deriveSeriesFromEditions } from '@/server/integrations/googlebooks';
import {
  googleBooksApiKeyOrNull,
  googleBooksApiKeySetting,
} from '@/server/db/settings/googlebooks';
import {
  searchBooks,
  getWork,
  getOLSeries,
  getOLSeriesWorks,
} from '@/server/integrations/openlibrary';
import type { OpenLibrarySearchHit } from '@/server/integrations/openlibrary';
import { searchAudiobooks } from '@/server/integrations/itunes/client';

const PROVIDER_TIMEOUT_MS = 8_000;

/**
 * Race a provider promise against the budget; timeouts AND rejections resolve
 * to the fallback (same idiom as discover/browse.ts).
 */
/** Every provider the query asked failed or timed out (distinct from "no match"). */
export class ProvidersUnavailableError extends Error {
  constructor() {
    super('every candidate provider failed or timed out');
    this.name = 'ProvidersUnavailableError';
  }
}

type Outcome = { ok: number; failed: number };

async function withTimeout<T>(p: Promise<T>, fallback: T, outcome?: Outcome): Promise<T> {
  let timedOut = false;
  const timeout = new Promise<T>((resolve) =>
    setTimeout(() => {
      timedOut = true;
      resolve(fallback);
    }, PROVIDER_TIMEOUT_MS),
  );
  try {
    const value = await Promise.race([p, timeout]);
    if (outcome) {
      if (timedOut) outcome.failed += 1;
      else outcome.ok += 1;
    }
    return value;
  } catch (err) {
    if (outcome) outcome.failed += 1;
    logger()
      .child({ component: 'book_series_candidates' })
      .warn({ err: (err as Error).message }, 'provider call failed; skipping');
    return fallback;
  }
}

export async function candidatesFromSelection(
  seriesRows: SeriesRow[],
): Promise<BookSeriesCandidate[]> {
  const detections = await Promise.all(
    seriesRows.map((s) => withTimeout(detectBookSeries(s), null)),
  );

  const byKey = new Map<string, BookSeriesCandidate>();
  detections.forEach((d, i) => {
    // A candidate must be provider-identifiable: without an externalId it can
    // neither merge with an existing collection nor be re-matched later.
    if (!d || !d.externalId || d.source === 'manual') return;
    const seriesRow = seriesRows[i]!;
    const key = `${d.source}:${d.externalId}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.matchedSeriesIds.push(seriesRow.id);
      // Keep the richest catalogue seen for this saga.
      if (d.entries.length > existing.entries.length) {
        existing.entries = d.entries;
        existing.totalBooks = d.entries.length || existing.totalBooks;
      }
      existing.coverUrl =
        existing.coverUrl ?? d.coverUrl ?? d.entries.find((e) => e.coverUrl)?.coverUrl ?? null;
      existing.description = existing.description ?? d.description;
      return;
    }
    byKey.set(key, {
      source: d.source,
      contentType: seriesRow.contentType as 'ebook' | 'audiobook',
      externalId: d.externalId,
      name: d.name,
      coverUrl: d.coverUrl ?? d.entries.find((e) => e.coverUrl)?.coverUrl ?? null,
      description: d.description,
      totalBooks: d.entries.length || null,
      entries: d.entries,
      matchedSeriesIds: [seriesRow.id],
    });
  });

  return [...byKey.values()].sort((a, b) => b.matchedSeriesIds.length - a.matchedSeriesIds.length);
}

export async function candidatesFromQuery(
  contentType: 'ebook' | 'audiobook',
  query: string,
): Promise<BookSeriesCandidate[]> {
  const outcome: Outcome = { ok: 0, failed: 0 };
  if (contentType === 'audiobook') {
    const out = await withTimeout(audiobookCandidatesFromQuery(query), [], outcome);
    if (outcome.ok === 0) throw new ProvidersUnavailableError();
    return out;
  }

  const [gbCandidate, olCandidates] = await Promise.all([
    withTimeout(googleBooksCandidateFromQuery(query), null, outcome),
    withTimeout(openLibraryCandidatesFromQuery(query), [] as BookSeriesCandidate[], outcome),
  ]);
  if (outcome.ok === 0) throw new ProvidersUnavailableError();
  return [...(gbCandidate ? [gbCandidate] : []), ...olCandidates];
}

async function googleBooksCandidateFromQuery(query: string): Promise<BookSeriesCandidate | null> {
  let apiKey: string | null = null;
  try {
    apiKey = googleBooksApiKeyOrNull(await googleBooksApiKeySetting.get());
  } catch {
    // Settings read failure - proceed keyless.
  }
  const editions = await searchSeriesVolumes(query, null, apiKey);
  const derived = deriveSeriesFromEditions(editions, query);
  const first = derived?.volumes[0];
  if (!derived || !first) return null;
  return {
    source: 'googlebooks',
    contentType: 'ebook',
    externalId: first.googleBooksVolumeId,
    name: query.trim(),
    coverUrl: derived.seriesCoverUrl ?? first.coverUrl,
    description: derived.seriesDescription,
    totalBooks: derived.totalVolumes || derived.volumes.length,
    entries: derived.volumes.map((v) => ({
      position: v.number,
      title: v.title,
      externalRef: v.googleBooksVolumeId,
      coverUrl: v.coverUrl,
    })),
    matchedSeriesIds: [],
  };
}

/** Each hit costs 2-3 further OL calls, so only the top few hits are walked. */
const OL_QUERY_HIT_CAP = 3;

type OLCandidatePrecursor = { seriesKey: string; candidate: BookSeriesCandidate };

/**
 * Walk a single search hit down to its series candidate. The three calls are
 * inherently sequential (each needs the previous call's result), but this
 * whole chain is independent of every other hit's chain - callers run it in
 * parallel across hits. Every sub-call stays individually contained so this
 * function never rejects; a failure at any step just yields null.
 */
async function olCandidateFromHit(hit: OpenLibrarySearchHit): Promise<OLCandidatePrecursor | null> {
  const work = await getWork(hit.olid, 0).catch(() => null);
  const seriesKey = work?.series?.[0]?.series.key;
  if (!seriesKey) return null;
  const info = await getOLSeries(seriesKey).catch(() => null);
  if (!info?.name) return null;
  const works = await getOLSeriesWorks(seriesKey).catch(
    () => [] as Awaited<ReturnType<typeof getOLSeriesWorks>>,
  );
  return {
    seriesKey,
    candidate: {
      source: 'openlibrary',
      contentType: 'ebook',
      externalId: seriesKey,
      name: info.name,
      coverUrl: works.find((w) => w.coverUrl)?.coverUrl ?? hit.coverUrl,
      description: null,
      totalBooks: works.length || null,
      entries: works.map((w, i) => ({
        position: i + 1,
        title: w.title,
        externalRef: w.workKey,
        coverUrl: w.coverUrl,
      })),
      matchedSeriesIds: [],
    },
  };
}

async function openLibraryCandidatesFromQuery(query: string): Promise<BookSeriesCandidate[]> {
  const hits = await searchBooks(query);
  // Each hit's chain runs in parallel with the others - only the 3 calls
  // WITHIN a hit are sequential (later calls need earlier results).
  const results = await Promise.all(
    hits.slice(0, OL_QUERY_HIT_CAP).map((hit) => olCandidateFromHit(hit)),
  );

  const seen = new Set<string>();
  const out: BookSeriesCandidate[] = [];
  for (const result of results) {
    if (!result || seen.has(result.seriesKey)) continue;
    seen.add(result.seriesKey);
    out.push(result.candidate);
  }
  return out;
}

async function audiobookCandidatesFromQuery(query: string): Promise<BookSeriesCandidate[]> {
  const hits = await searchAudiobooks(query);
  const byCollection = new Map<string, BookSeriesCandidate>();
  for (const hit of hits) {
    if (!hit.collectionId || !hit.collectionName) continue;
    const key = String(hit.collectionId);
    const entry = {
      position: null,
      title: hit.trackName ?? hit.title,
      externalRef: hit.id,
      coverUrl: hit.coverUrl,
    };
    const existing = byCollection.get(key);
    if (existing) {
      existing.entries.push(entry);
      existing.coverUrl = existing.coverUrl ?? hit.coverUrl;
      continue;
    }
    byCollection.set(key, {
      source: 'itunes',
      contentType: 'audiobook',
      externalId: key,
      name: hit.collectionName,
      coverUrl: hit.coverUrl,
      description: null,
      totalBooks: null,
      entries: [entry],
      matchedSeriesIds: [],
    });
  }
  return [...byCollection.values()];
}
