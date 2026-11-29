import { getQualityProfile } from '@/server/db/quality-profiles';
import { eq } from 'drizzle-orm';
import type { SeriesRow, ReleaseRow } from '@/server/db/schema';
import { getDb } from '@/server/db/client';
import { ownedChapterNumbers } from '@/server/db/chapter-ownership';
import { libraryFiles, volumes, chapters } from '@/server/db/schema';
import {
  listReleasesBySeries,
  listReleasesBySeriesAndIndexers,
  isReleaseInGrabBackoff,
  recordGrabFailure,
  clearGrabFailure,
} from '@/server/db/releases';
import { listIndexers, isManualOnlyIndexer } from '@/server/db/indexers';
import {
  listDownloadsForReleaseIds,
  hasActiveDownloadForSeriesTarget,
  countActiveDownloadsByClient,
  listActiveDownloadsForSeries,
} from '@/server/db/downloads';
import { getLink } from '@/server/db/suwayomi-links';
import { getSeries } from '@/server/db/series';
import {
  suwayomiSetting,
  isSuwayomiConfigured,
  type SuwayomiSettings,
} from '@/server/db/settings/suwayomi';
import { getTorrentClient } from '@/server/torrent-clients';
import { grabRelease } from '@/server/grabber';
import { logger } from '@/server/logger';
import { safeNotifyFailure } from '@/server/notifications';
import { autoGrabSetting } from '@/server/db/settings/auto-grab';
import { recordAuditEvent } from '@/server/audit/record';
import {
  decideGrabs,
  candidatesFor,
  eligibleReleasesFor,
  futureEligibleReleases,
  rangeCovers,
} from './decide';
import { ensureFutureFloor } from '@/server/series/future-floor';
import { suwayomiChapterTargets, pickSuwayomiReleases } from './suwayomi';
import { suwayomiRefFromLink } from '@/server/download-clients/suwayomi';

// Grab-error codes that mean "this particular release/indexer didn't work, try
// the next candidate covering the same target(s)". Distinct from terminal codes
// (not-configured stops the whole cycle) and already-grabbed (target handled).
const RETRYABLE_GRAB_CODES: ReadonlySet<string> = new Set([
  'download-link-failed',
  'qbt-not-visible',
  'qbt-add-failed',
  'suwayomi-add-failed',
  'malformed-link',
  'not-found',
  'orphaned',
  // The chosen release duplicates a torrent already tracked (often a rejected
  // twin on another indexer). Skip it and try the next-best candidate covering
  // the same target; checkHashDuplicate has already excluded it going forward.
  'duplicate-grab',
]);

const ACTIVE: ReadonlySet<string> = new Set(['queued', 'downloading', 'importing']);

export type AutoGrabResult = {
  seriesId: number;
  decisions: number;
  succeeded: number;
  skipped: number;
  failed: { releaseId: number; reason: string }[];
};

// One auto-grab cycle per series at a time in this process. Polls, searches and
// the Suwayomi poll all call in; the per-target guard is check-then-act, so two
// concurrent cycles could each grab a different release for the same target.
// Calls queue behind the running one (each re-reads the stored state).
const seriesChains = new Map<number, Promise<unknown>>();

export function runAutoGrabForSeries(seriesIn: SeriesRow): Promise<AutoGrabResult> {
  const prev = seriesChains.get(seriesIn.id) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => runAutoGrabCycle(seriesIn));
  seriesChains.set(seriesIn.id, next);
  void next
    .catch(() => {})
    .finally(() => {
      if (seriesChains.get(seriesIn.id) === next) seriesChains.delete(seriesIn.id);
    });
  return next;
}

async function runAutoGrabCycle(seriesIn: SeriesRow): Promise<AutoGrabResult> {
  const log = logger().child({ component: 'auto-grab', seriesId: seriesIn.id });
  const result: AutoGrabResult = {
    seriesId: seriesIn.id,
    decisions: 0,
    succeeded: 0,
    skipped: 0,
    failed: [],
  };
  // Callers pass a row read before a long search or poll; monitoring may have
  // changed since (Monitor all, then back to future). Act on the stored row.
  const current = await getSeries(seriesIn.id);
  if (!current || current.monitoring === 'none') return result;
  const series = await ensureFutureFloor(current);

  const autoGrabCfg = await autoGrabSetting.get();

  // MAM releases (from interactive search) must never be auto-grabbed — exclude
  // them from candidate selection regardless of how they entered the table.
  const allIndexers = await listIndexers();
  const manualOnlyIndexerIds = new Set(
    allIndexers.filter((i) => isManualOnlyIndexer(i.kind)).map((i) => i.id),
  );
  // Suwayomi releases are not torrents: they stay out of the torrent decision
  // engine and go through the Suwayomi pass after the torrent decisions. They
  // are loaded uncapped and apart from the torrent list: they score below
  // every torrent, so in a shared capped list a long series' oldest chapters
  // would never be seen.
  const suwayomiIndexerIds = new Set(
    allIndexers.filter((i) => i.kind === 'suwayomi').map((i) => i.id),
  );
  const releases = [
    ...(await listReleasesBySeries(series.id, 500, { excludeIndexerIds: [...suwayomiIndexerIds] })),
    ...(await listReleasesBySeriesAndIndexers(series.id, [...suwayomiIndexerIds])),
  ];
  if (releases.length === 0) return result;

  // Releases whose last grab failed and are still inside their backoff window.
  // They're excluded from both decision-making and the fallback candidate list,
  // so a broken indexer / dead torrent isn't hammered — or re-notified — every
  // poll cycle. Once the window elapses the release is eligible again.
  const now = Date.now();
  const backedOff = new Set(
    releases.filter((r) => isReleaseInGrabBackoff(r, now)).map((r) => r.id),
  );
  // Permanently rejected releases (bad content / wrong format). Never grabbed
  // again — excluded from both decision-making and the fallback candidate list,
  // so auto-grab picks the next-best release for the same target(s) instead.
  const rejected = new Set(releases.filter((r) => r.rejectedAt != null).map((r) => r.id));
  // Releases are stored under the profile as it was when they were matched;
  // re-check size and language against the current one, so editing a profile
  // takes effect for what is already stored.
  const profile = await getQualityProfile(series.qualityProfileId);
  const profileAllows = (r: (typeof releases)[number]): boolean => {
    // Suwayomi chapters carry no size or language and never pass the matcher.
    if (!profile || suwayomiIndexerIds.has(r.indexerId)) return true;
    // A release without a known size is not judged on size.
    if (r.sizeBytes > 0) {
      const sizeMb = r.sizeBytes / (1024 * 1024);
      if (profile.minSizeMb != null && sizeMb < profile.minSizeMb) return false;
      if (profile.maxSizeMb != null && sizeMb > profile.maxSizeMb) return false;
    }
    try {
      const langs: unknown = JSON.parse(profile.preferredLanguagesJson);
      if (Array.isArray(langs) && langs.length > 0 && !langs.includes(r.language ?? 'en')) {
        return false;
      }
    } catch {
      /* unreadable preference: accept */
    }
    return true;
  };
  const usableReleases = releases.filter(
    (r) =>
      !backedOff.has(r.id) &&
      !rejected.has(r.id) &&
      !manualOnlyIndexerIds.has(r.indexerId) &&
      profileAllows(r),
  );
  const suwayomiCfg = await suwayomiSetting.get();
  const suwayomiOn = isSuwayomiConfigured(suwayomiCfg);
  // Suwayomi-only install: with no qBittorrent, torrent releases are skipped
  // instead of attempted (each attempt would fail with `not-configured`), so
  // nothing backs off or notifies, and they cover no Suwayomi target. With
  // neither client configured, the torrent path runs as before (its
  // `not-configured` result already skips quietly).
  const skipTorrents = suwayomiOn && (await getTorrentClient()) === null;
  const eligibleReleases = skipTorrents
    ? []
    : usableReleases.filter((r) => !suwayomiIndexerIds.has(r.indexerId));
  const suwayomiReleases = usableReleases.filter((r) => suwayomiIndexerIds.has(r.indexerId));

  // Compute owned + active sets
  const ownedVolumes = new Set<number>();
  const ownedChapters = new Set<number>();
  if (series.granularity === 'volume') {
    const rows = await getDb()
      .select({ number: volumes.number })
      .from(libraryFiles)
      .innerJoin(volumes, eq(libraryFiles.volumeId, volumes.id))
      .where(eq(libraryFiles.seriesId, series.id));
    rows.forEach((r) => ownedVolumes.add(r.number));
  } else {
    (await ownedChapterNumbers(series)).forEach((n) => ownedChapters.add(n));
  }

  let totalKnownChapters: number[] | undefined;
  if (series.granularity === 'chapter') {
    const allCh = await getDb()
      .select({ numberSort: chapters.numberSort })
      .from(chapters)
      .where(eq(chapters.seriesId, series.id));
    totalKnownChapters = allCh.map((r) => r.numberSort);
  }

  const downloadRows = await listDownloadsForReleaseIds(releases.map((r) => r.id));
  const activeDownloadReleaseIds = new Set(
    downloadRows.filter((d) => ACTIVE.has(d.status)).map((d) => d.releaseId),
  );
  const importedReleaseIds = new Set(
    downloadRows.filter((d) => d.status === 'imported').map((d) => d.releaseId),
  );

  // Apply the single-book guard once so that BOTH the decision engine and the
  // fallback candidatesFor call below use the same filtered set. Filtering here
  // (rather than duplicating the predicate) is the DRY fix for I2: without it,
  // candidatesFor receives the UNFILTERED list and can surface a multi-book
  // batch as a fallback candidate for a single-volume series.
  // The `future` floor filter rides along so a fallback is never a backlog batch.
  const singleBookFiltered = futureEligibleReleases(
    series,
    eligibleReleasesFor(series, eligibleReleases),
    series.futureFloor,
  );

  const volumeNumbers =
    series.granularity === 'volume'
      ? (
          await getDb()
            .select({ number: volumes.number })
            .from(volumes)
            .where(eq(volumes.seriesId, series.id))
        ).map((r) => r.number)
      : [];

  const decisions = decideGrabs({
    series,
    volumeNumbers,
    releases: singleBookFiltered,
    ownedVolumes,
    ownedChapters,
    activeDownloadReleaseIds,
    importedReleaseIds,
    totalKnownChapters,
    futureFloor: series.futureFloor,
  });
  result.decisions = decisions.length;

  if (autoGrabCfg.dryRun) {
    // Dry-run mode: skip grabRelease entirely. Emit one audit event per decision.
    for (const d of decisions) {
      await recordAuditEvent({
        actor: { kind: 'system' },
        action: 'auto_grab.dry_run_decision',
        target: { kind: 'series', id: String(series.id) },
        metadata: {
          releaseId: d.releaseId,
          reason: d.reason,
          targets: d.targets,
        },
      });
      result.skipped++;
      log.info(
        { releaseId: d.releaseId, reason: d.reason, targets: d.targets },
        'auto-grab dry-run decision',
      );
    }
  }

  // releaseIds we've already handed to grabRelease this cycle — so a release
  // that covers two targets, or appears as a fallback in two decisions, is never
  // grabbed twice.
  const attempted = new Set<number>();
  // Dry-run already recorded the decisions above; only live mode grabs.
  decisionLoop: for (const d of autoGrabCfg.dryRun ? [] : decisions) {
    // Per-target active-grab guard: if ANY target in this decision already has
    // an active (queued/downloading/completed/importing/imported) download in the
    // DB, skip the entire decision this cycle.  A failed/stalled download is NOT
    // active, so once it's been marked `failed` the next cycle is free to grab
    // the next-best candidate for the same target.  This prevents opening a 2nd
    // release while an earlier grab is still in flight.
    let targetAlreadyActive = false;
    for (const target of d.targets) {
      if (await hasActiveDownloadForSeriesTarget(series.id, target, series.granularity)) {
        targetAlreadyActive = true;
        break;
      }
    }
    if (targetAlreadyActive) {
      result.skipped++;
      log.info(
        { releaseId: d.releaseId, reason: d.reason, targets: d.targets },
        'auto-grab skipped — target already has an active download',
      );
      continue;
    }

    const exclude = new Set<number>([
      ...activeDownloadReleaseIds,
      ...importedReleaseIds,
      ...backedOff,
      ...rejected,
      ...attempted,
    ]);
    const candidates = candidatesFor(d, singleBookFiltered, exclude);

    let handled = false;
    let usedFallback = false;
    let lastErr: { code: string; message: string } | null = null;
    // Releases we actually tried-and-failed this decision — each gets its grab
    // failure recorded so it backs off next cycle.
    const failedThisDecision: number[] = [];

    for (const releaseId of candidates) {
      if (attempted.has(releaseId)) continue;
      attempted.add(releaseId);
      const r = await grabRelease(releaseId);

      if (r.ok) {
        await clearGrabFailure(releaseId);
        result.succeeded++;
        await recordAuditEvent({
          actor: { kind: 'system' },
          action: 'auto_grab.grabbed',
          target: { kind: 'series', id: String(series.id) },
          metadata: {
            releaseId,
            reason: d.reason,
            targets: d.targets,
            ...(usedFallback ? { viaFallback: true } : {}),
          },
        });
        log.info(
          { releaseId, reason: d.reason, targets: d.targets, viaFallback: usedFallback },
          'auto-grab succeeded',
        );
        handled = true;
        break;
      }

      const code = r.error.code;
      if (code === 'not-configured') {
        // qbt unconfigured — no point trying anything else this cycle.
        result.skipped++;
        log.info({ releaseId, code }, 'auto-grab skipped (no torrent client configured)');
        break decisionLoop;
      }
      if (code === 'already-grabbed') {
        // This target is already covered by an active download — done, no fail.
        await clearGrabFailure(releaseId);
        result.skipped++;
        log.info({ releaseId, code }, 'auto-grab skipped (already grabbed)');
        handled = true;
        break;
      }

      lastErr = { code, message: r.error.message };
      failedThisDecision.push(releaseId);
      if (RETRYABLE_GRAB_CODES.has(code)) {
        usedFallback = true;
        log.warn(
          { releaseId, code, targets: d.targets },
          'auto-grab candidate failed — trying another indexer',
        );
        continue; // fall through to the next-best release for the same target(s)
      }
      // Unknown/other code: stop trying candidates for this decision.
      break;
    }

    if (!handled) {
      const reason = lastErr?.code ?? 'no-candidate';
      result.failed.push({ releaseId: d.releaseId, reason });
      log.warn(
        { releaseId: d.releaseId, error: lastErr, candidates: candidates.length },
        'auto-grab failed (all candidates exhausted)',
      );

      // Record the failure on every release we tried so they back off and aren't
      // re-attempted next cycle. Notify ONLY on the primary release's FIRST
      // failure — repeats after the backoff window expires stay silent, which is
      // what stops the per-cycle Discord flood for a persistently-broken target.
      const primaryWasFresh = (releases.find((r) => r.id === d.releaseId)?.grabAttempts ?? 0) === 0;
      for (const failedId of failedThisDecision) {
        await recordGrabFailure(failedId);
      }
      if (
        lastErr &&
        lastErr.code !== 'orphaned' &&
        lastErr.code !== 'not-found' &&
        primaryWasFresh
      ) {
        await safeNotifyFailure('grab', null, `[${lastErr.code}] ${lastErr.message}`);
      }
    }
  }

  if (suwayomiOn && suwayomiReleases.length > 0) {
    await runSuwayomiPass({
      series,
      result,
      log,
      dryRun: autoGrabCfg.dryRun,
      cfg: suwayomiCfg,
      suwayomiReleases: suwayomiReleases.filter(
        (r) => !activeDownloadReleaseIds.has(r.id) && !importedReleaseIds.has(r.id),
      ),
      // Imported releases are never grabbed again, so they cover nothing (a
      // chapter missing from an imported batch stays fillable); active ones
      // are handled through the active downloads.
      torrentReleases: singleBookFiltered.filter(
        (r) => !importedReleaseIds.has(r.id) && !activeDownloadReleaseIds.has(r.id),
      ),
      ownedVolumes,
      ownedChapters,
      releases,
    });
  }

  return result;
}

const SUWAYOMI_ACTIVE: ('queued' | 'downloading' | 'completed' | 'importing')[] = [
  'queued',
  'downloading',
  'completed',
  'importing',
];

/**
 * Suwayomi pass: after the torrent decisions, fetch the chapters no eligible
 * torrent covers, at most `maxEnqueuePerSeriesPerCycle` per series and never
 * past `maxConcurrentDownloads` active Suwayomi downloads overall. Only for a
 * series with a confirmed link (no grabs while proposed or broken).
 */
async function runSuwayomiPass(ctx: {
  series: SeriesRow;
  result: AutoGrabResult;
  log: ReturnType<typeof logger>;
  dryRun: boolean;
  cfg: SuwayomiSettings;
  suwayomiReleases: ReleaseRow[];
  torrentReleases: ReleaseRow[];
  ownedVolumes: Set<number>;
  ownedChapters: Set<number>;
  releases: ReleaseRow[];
}): Promise<void> {
  const { series, result, log, cfg } = ctx;
  const link = await getLink(series.id);
  if (!link || link.status !== 'confirmed') return;
  // Only releases of the manga the series is linked to now: after a re-link
  // the old manga's releases stay in the table but are never grabbed.
  const linkedReleases = ctx.suwayomiReleases.filter(
    (r) => suwayomiRefFromLink(r.link)?.mangaId === link.mangaId,
  );
  if (linkedReleases.length === 0) return;

  const limit = Math.min(
    cfg.maxEnqueuePerSeriesPerCycle,
    cfg.maxConcurrentDownloads - (await countActiveDownloadsByClient('suwayomi')),
  );
  if (limit <= 0) return;

  const chapterRows = await getDb()
    .select({
      numberSort: chapters.numberSort,
      volumeId: chapters.volumeId,
      volumeNumber: volumes.number,
    })
    .from(chapters)
    .leftJoin(volumes, eq(chapters.volumeId, volumes.id))
    .where(eq(chapters.seriesId, series.id));

  const isVolume = series.granularity === 'volume';
  // Volume series: chapter files still count (loose chapters before bundling).
  // The ownedThroughChapter floor belongs to chapter series only (a stale one
  // left on a volume series must not hide chapters).
  const ownedChapterSet = isVolume
    ? await ownedChapterNumbers({ id: series.id, ownedThroughChapter: null })
    : ctx.ownedChapters;

  const torrentCoveredVolumes = new Set<number>();
  const torrentCoveredChapters = new Set<number>();
  const activeChapterNumbers = new Set<number>();
  const volumeNumbers = new Set(
    chapterRows.map((c) => c.volumeNumber).filter((n): n is number => n !== null),
  );
  // A volume/batch release covers volumes in a volume series; anything else
  // (and every release in a chapter series) covers chapter numbers.
  const markCovered = (r: ReleaseRow, vols: Set<number>, chs: Set<number>): void => {
    if (isVolume && r.targetKind !== 'chapter') {
      for (const v of volumeNumbers) if (rangeCovers(r, v)) vols.add(v);
      return;
    }
    for (const c of chapterRows) if (rangeCovers(r, c.numberSort)) chs.add(c.numberSort);
  };
  for (const r of ctx.torrentReleases)
    markCovered(r, torrentCoveredVolumes, torrentCoveredChapters);
  // In-flight downloads on any client: an active volume torrent covers its
  // volumes, an active chapter download its chapters.
  for (const { release } of await listActiveDownloadsForSeries(series.id, SUWAYOMI_ACTIVE)) {
    markCovered(release, torrentCoveredVolumes, activeChapterNumbers);
  }

  const targets = suwayomiChapterTargets({
    series,
    chapters: chapterRows,
    ownedVolumeNumbers: ctx.ownedVolumes,
    ownedChapterNumbers: ownedChapterSet,
    torrentCoveredVolumes,
    torrentCoveredChapters,
    activeChapterNumbers,
    futureFloor: series.futureFloor,
  });
  const picks = pickSuwayomiReleases(targets, linkedReleases, limit);
  result.decisions += picks.length;

  for (const pick of picks) {
    const meta = {
      releaseId: pick.id,
      reason: 'suwayomi-chapter',
      targets: [pick.targetLow],
    };
    if (ctx.dryRun) {
      await recordAuditEvent({
        actor: { kind: 'system' },
        action: 'auto_grab.dry_run_decision',
        target: { kind: 'series', id: String(series.id) },
        metadata: meta,
      });
      result.skipped++;
      log.info(meta, 'auto-grab dry-run decision');
      continue;
    }

    const r = await grabRelease(pick.id);
    if (r.ok) {
      // No clearGrabFailure here: an enqueue is not a download. The backoff is
      // cleared when the chapter imports (see updateDownload).
      result.succeeded++;
      await recordAuditEvent({
        actor: { kind: 'system' },
        action: 'auto_grab.grabbed',
        target: { kind: 'series', id: String(series.id) },
        metadata: meta,
      });
      log.info(meta, 'auto-grab succeeded (suwayomi)');
      continue;
    }
    const code = r.error.code;
    if (code === 'not-configured') {
      result.skipped++;
      log.info({ releaseId: pick.id, code }, 'auto-grab skipped (suwayomi not configured)');
      break;
    }
    if (code === 'already-grabbed') {
      result.skipped++;
      continue;
    }
    // Same backoff + first-failure-only notification as the torrent path.
    result.failed.push({ releaseId: pick.id, reason: code });
    log.warn({ releaseId: pick.id, code }, 'auto-grab failed (suwayomi)');
    const wasFresh = (ctx.releases.find((x) => x.id === pick.id)?.grabAttempts ?? 0) === 0;
    await recordGrabFailure(pick.id);
    if (code !== 'orphaned' && code !== 'not-found' && wasFresh) {
      await safeNotifyFailure('grab', null, `[${code}] ${r.error.message}`);
    }
  }
}
