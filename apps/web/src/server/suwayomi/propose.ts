import {
  fetchChapters,
  LOCAL_SOURCE_ID,
  searchSource,
  SuwayomiError,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';
import { titleMatches } from '@/server/matcher/titles';
import type { ParsedRelease } from '@/server/parser/release';
import type { SeriesRow } from '@/server/db/schema';
import { getLink, upsertProposedLink } from '@/server/db/suwayomi-links';
import { logger } from '@/server/logger';

export { needsGranularityChoice } from '@/server/db/suwayomi-links';

/** Below this chapter-count closeness a title match is not proposed. */
export const MIN_PROPOSE_SCORE = 0.2;

/**
 * Chapter-count lookups per source when several candidates match the title.
 * `fetchChapters` makes Suwayomi scrape the source, so it is kept to the few
 * title-matching candidates (never every search hit).
 */
const MAX_CHAPTER_LOOKUPS = 3;

export type ProposeOutcome = 'proposed' | 'no-match' | 'skipped';

type Candidate = { mangaId: number; title: string; url: string; thumbnailUrl: string | null };

const LINKABLE = new Set(['manga', 'comic']);

/** A synthetic parsed release so the import/scan title matcher can judge a candidate. */
function asRelease(title: string): ParsedRelease {
  return {
    cleanTitle: title,
    targetKind: 'chapter',
    targetLow: null,
    targetHigh: null,
    group: null,
    language: 'en',
    isBatch: false,
    confidence: 1,
    contentTypeHint: null,
    debug: { matched: null, stripped: title },
  };
}

/** Chapter-count closeness: 1 when equal (or the total is unknown), toward 0 as they diverge. */
export function chapterScore(count: number, total: number | null): number {
  if (total == null || total <= 0) return 1;
  return 1 - Math.abs(count - total) / Math.max(count, total, 1);
}

async function chapterCount(conn: SuwayomiConnection, mangaId: number): Promise<number> {
  const chs = await fetchChapters(conn, mangaId);
  return new Set(chs.map((c) => c.number)).size;
}

function titlesOf(series: SeriesRow): string[] {
  const out: string[] = [];
  for (const t of [series.titleEnglish, series.titleRomaji, series.titleNative]) {
    const v = t?.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Title-matching candidates on one source, from the first title that yields any. */
async function matchesOnSource(
  series: SeriesRow,
  conn: SuwayomiConnection,
  sourceId: string,
  titles: string[],
): Promise<Candidate[]> {
  for (const title of titles) {
    const hits = await searchSource(conn, sourceId, title);
    const seen = new Set<number>();
    const matches = hits.filter((h) => {
      if (seen.has(h.mangaId) || !titleMatches(asRelease(h.title), series)) return false;
      seen.add(h.mangaId);
      return true;
    });
    if (matches.length > 0) return matches;
  }
  return [];
}

/**
 * Propose a Suwayomi link for a manga/comic series. Searches the preferred
 * sources in order with the English, romaji and native titles, and stops at
 * the first source with a title match scoring at least {@link MIN_PROPOSE_SCORE}.
 *
 * - `skipped`: not manga/comic, or the link is already confirmed or rejected.
 * - A GraphQL error on one source skips that source.
 * - `unreachable` / `auth` (and other non-GraphQL) Suwayomi errors propagate,
 *   so a caller looping over many series can stop.
 */
export async function proposeLinkForSeries(
  series: SeriesRow,
  conn: SuwayomiConnection,
  preferredSources: { id: string; name: string }[],
): Promise<ProposeOutcome> {
  if (!LINKABLE.has(series.contentType)) return 'skipped';
  const existing = await getLink(series.id);
  if (existing && (existing.status === 'confirmed' || existing.status === 'rejected')) {
    return 'skipped';
  }

  const titles = titlesOf(series);
  if (titles.length === 0) return 'no-match';
  const log = logger().child({ component: 'suwayomi-propose', seriesId: series.id });

  for (const source of preferredSources) {
    if (source.id === LOCAL_SOURCE_ID) continue;
    try {
      const matches = await matchesOnSource(series, conn, source.id, titles);
      if (matches.length === 0) continue;

      const total = series.totalChapters;
      const pool = total == null || total <= 0 ? matches.slice(0, 1) : matches;
      let best: { c: Candidate; count: number; score: number } | null = null;
      for (const c of pool.slice(0, MAX_CHAPTER_LOOKUPS)) {
        const count = await chapterCount(conn, c.mangaId);
        const score = chapterScore(count, total);
        if (!best || score > best.score) best = { c, count, score };
      }
      if (!best || best.score < MIN_PROPOSE_SCORE) continue;

      await upsertProposedLink({
        seriesId: series.id,
        sourceId: source.id,
        sourceName: source.name,
        mangaId: best.c.mangaId,
        mangaTitle: best.c.title,
        mangaUrl: best.c.url,
        thumbnailUrl: best.c.thumbnailUrl,
        chapterCount: best.count,
        score: best.score,
      });
      return 'proposed';
    } catch (err) {
      if (err instanceof SuwayomiError && err.code === 'graphql') {
        log.warn({ err, sourceId: source.id }, 'suwayomi source failed; trying the next one');
        continue;
      }
      throw err;
    }
  }
  return 'no-match';
}
