import { eq, and, isNotNull, sql } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { libraryFiles, releases, type SeriesRow } from '@/server/db/schema';
import { listChaptersBySeries, upsertChapterByNumberSort } from '@/server/db/chapters';
import { findReleaseByIndexerGuid, upsertReleaseByGuid } from '@/server/db/releases';
import { listMonitoredSeries } from '@/server/db/series';
import {
  listConfirmedLinks,
  markLinkBroken,
  markLinkPolled,
  needsGranularityChoice,
  type SuwayomiLinkRow,
} from '@/server/db/suwayomi-links';
import {
  fetchChapters,
  SuwayomiError,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';
import { runAutoGrabForSeries } from '@/server/auto-grab/run';
import { logger } from '@/server/logger';

/**
 * Suwayomi releases rank below any normal torrent release; among duplicates of
 * the same chapter the scanlator we already own the most files from wins.
 */
export function suwayomiScore(scanlator: string | null, counts: Map<string, number>): number {
  return -1000 + (scanlator ? (counts.get(scanlator) ?? 0) : 0);
}

/** Owned chapter files of a series grouped by their source release's group name. */
async function ownedScanlatorCounts(seriesId: number): Promise<Map<string, number>> {
  const rows = await getDb()
    .select({ group: releases.groupName, n: sql<number>`count(*)` })
    .from(libraryFiles)
    .innerJoin(releases, eq(libraryFiles.sourceReleaseId, releases.id))
    .where(
      and(
        eq(libraryFiles.seriesId, seriesId),
        isNotNull(libraryFiles.chapterId),
        isNotNull(releases.groupName),
      ),
    )
    .groupBy(releases.groupName);
  const out = new Map<string, number>();
  for (const r of rows) if (r.group) out.set(r.group, Number(r.n));
  return out;
}

/** True only when the client reports the manga itself as gone. */
export function isMangaMissingError(err: unknown): boolean {
  return err instanceof SuwayomiError && err.code === 'not-found';
}

function displayTitle(s: SeriesRow): string {
  return s.titleEnglish ?? s.titleRomaji ?? s.titleNative ?? `Series ${s.id}`;
}

/**
 * Turn one linked manga's Suwayomi chapters into `chapters` rows (only when
 * missing; never touching volume_id) and chapter releases. A manga Suwayomi no
 * longer has marks the link broken and upserts nothing. Other errors (including
 * auth/unreachable) propagate to the caller.
 */
export async function pollSuwayomiSeries(
  indexerId: number,
  link: SuwayomiLinkRow,
  series: SeriesRow,
  conn: SuwayomiConnection,
): Promise<{ releasesUpserted: number }> {
  let fetched;
  try {
    fetched = await fetchChapters(conn, link.mangaId);
  } catch (err) {
    if (isMangaMissingError(err)) {
      await markLinkBroken(series.id, (err as Error).message);
      return { releasesUpserted: 0 };
    }
    throw err;
  }

  const counts = await ownedScanlatorCounts(series.id);
  const known = new Set((await listChaptersBySeries(series.id)).map((c) => c.numberSort));
  const title = displayTitle(series);
  let releasesUpserted = 0;

  for (const ch of fetched) {
    const numberText = String(ch.number);
    if (!known.has(ch.number)) {
      await upsertChapterByNumberSort(series.id, ch.number, {
        numberText,
        title: ch.name || null,
        releaseDate: ch.uploadDate,
      });
      known.add(ch.number);
    }
    const guid = `suwayomi:${link.mangaId}:${ch.chapterId}`;
    // Without a source date, keep the first-seen time so the release does not
    // look newer on every poll.
    const publishedAt =
      ch.uploadDate ?? (await findReleaseByIndexerGuid(indexerId, guid))?.publishedAt ?? new Date();
    await upsertReleaseByGuid({
      indexerId,
      indexerGuid: guid,
      seriesId: series.id,
      title: `${title} - Ch. ${numberText}${ch.scanlator ? ` [${ch.scanlator}]` : ''}`,
      link: guid,
      targetKind: 'chapter',
      targetLow: ch.number,
      targetHigh: ch.number,
      groupName: ch.scanlator,
      language: 'en',
      sizeBytes: 0,
      seeders: 0,
      leechers: 0,
      publishedAt,
      score: suwayomiScore(ch.scanlator, counts),
    });
    releasesUpserted++;
  }
  return { releasesUpserted };
}

export type SuwayomiPollResult = {
  /** Links scraped this run. */
  seriesProcessed: number;
  /** Auto-grab passes run from stored releases (links not scraped this run). */
  grabPasses?: number;
  releasesUpserted: number;
  errors: { seriesId: number; message: string }[];
  /** Set when another run was still in progress and this one did nothing. */
  skipped?: 'already-running';
};

/**
 * How often one linked manga is re-scraped. Each poll is a live scrape of the
 * source site, so this is hours: the Suwayomi indexer row's own (shorter)
 * interval only decides how often bookkeeprr looks for links that are due.
 * A newly confirmed or re-linked link is due at once.
 */
export const SUWAYOMI_LINK_POLL_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Stop starting new links after this long so a run stays well inside the
 * indexer_poll job timeout (60 s); links not reached stay due for the next run.
 */
export const SUWAYOMI_POLL_BUDGET_MS = 40_000;

function isLinkDue(link: SuwayomiLinkRow, now: number): boolean {
  const checked = link.lastCheckedAt?.getTime() ?? null;
  if (checked === null) return true;
  // Confirmed (or re-pointed) since the last check: poll right away.
  if (link.confirmedAt && link.confirmedAt.getTime() >= checked) return true;
  return now - checked >= SUWAYOMI_LINK_POLL_INTERVAL_MS;
}

// In-process single flight: a run that outlives its job timeout keeps going
// (the runner cannot cancel it), so a retry or the next fanout must not start
// a second, overlapping scrape of every source. This assumes one worker
// process drains indexer_poll (the only runner today).
let running = false;

/**
 * One Suwayomi poll run (the indexer's poll interval):
 * 1. Scrape the confirmed links of monitored series that are due, oldest
 *    check first, within a time budget (at least one link per run), and run
 *    auto-grab for each.
 * 2. Run auto-grab from the stored releases for every other monitored,
 *    confirmed link, with no source scrape. Grabs (and backoff retries) thus
 *    follow the poll interval, not the hours-long scrape cadence, so a
 *    backlog drips in every cycle. The per-cycle and concurrency caps apply
 *    inside the auto-grab pass as always.
 * 'unreachable'/'auth' errors abort the whole run, grab passes included (the
 * server is down; no link is blamed). Any other error is recorded per series
 * and the loop continues. Overlapping runs return at once with
 * `skipped: 'already-running'`.
 */
export async function runSuwayomiPoll(
  indexerId: number,
  conn: SuwayomiConnection,
  opts: { budgetMs?: number } = {},
): Promise<SuwayomiPollResult> {
  if (running) {
    return { seriesProcessed: 0, releasesUpserted: 0, errors: [], skipped: 'already-running' };
  }
  running = true;
  try {
    return await pollDueLinks(indexerId, conn, opts.budgetMs ?? SUWAYOMI_POLL_BUDGET_MS);
  } finally {
    running = false;
  }
}

async function pollDueLinks(
  indexerId: number,
  conn: SuwayomiConnection,
  budgetMs: number,
): Promise<SuwayomiPollResult> {
  const log = logger().child({ component: 'suwayomi_poll' });
  const result: SuwayomiPollResult = { seriesProcessed: 0, releasesUpserted: 0, errors: [] };
  const monitored = new Map(
    (await listMonitoredSeries(['all', 'future', 'missing'])).map((s) => [s.id, s]),
  );
  const started = Date.now();
  const confirmed = await listConfirmedLinks();
  const due = confirmed
    .filter((l) => isLinkDue(l, started))
    .sort((a, b) => (a.lastCheckedAt?.getTime() ?? 0) - (b.lastCheckedAt?.getTime() ?? 0));
  // Series that already had an auto-grab pass this run (scraped ones).
  const grabbed = new Set<number>();
  let aborted = false;

  for (const link of due) {
    const s = monitored.get(link.seriesId);
    if (!s) continue;
    // Volume-granularity series with no chapter mapped to a volume are excluded
    // from Suwayomi grabs; spare the source entirely.
    if (await needsGranularityChoice(s)) continue;
    if (result.seriesProcessed > 0 && Date.now() - started >= budgetMs) break;
    result.seriesProcessed++;
    try {
      const { releasesUpserted } = await pollSuwayomiSeries(indexerId, link, s, conn);
      await markLinkPolled(s.id, link.mangaId);
      result.releasesUpserted += releasesUpserted;
      if (releasesUpserted > 0) {
        grabbed.add(s.id);
        const ag = await runAutoGrabForSeries(s);
        log.info({ seriesId: s.id, autoGrab: ag }, 'auto-grab cycle complete');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push({ seriesId: s.id, message });
      if (err instanceof SuwayomiError && (err.code === 'unreachable' || err.code === 'auth')) {
        log.warn({ err: message }, 'suwayomi unreachable/auth failure; aborting poll run');
        aborted = true;
        break;
      }
      // Checked (and failed): wait for the interval instead of retrying the
      // same failing scrape every run.
      await markLinkPolled(s.id, link.mangaId);
      log.warn({ seriesId: s.id, err: message }, 'suwayomi per-series error; continuing');
    }
  }
  if (aborted) return result;

  // Grab pass from stored releases for every other monitored, confirmed link.
  // Same budget: links not reached get their pass next run.
  result.grabPasses = 0;
  for (const link of confirmed) {
    const s = monitored.get(link.seriesId);
    if (!s || grabbed.has(s.id)) continue;
    if (await needsGranularityChoice(s)) continue;
    if (result.grabPasses > 0 && Date.now() - started >= budgetMs) break;
    result.grabPasses++;
    try {
      const ag = await runAutoGrabForSeries(s);
      if (ag.decisions > 0) log.info({ seriesId: s.id, autoGrab: ag }, 'auto-grab pass complete');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push({ seriesId: s.id, message });
      log.warn({ seriesId: s.id, err: message }, 'suwayomi auto-grab pass failed; continuing');
    }
  }
  return result;
}
