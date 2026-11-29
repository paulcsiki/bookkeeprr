import { and, asc, count, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { getDb } from './client';
import {
  chapters,
  libraryFiles,
  series,
  suwayomiLinks,
  type SeriesRow,
  type SuwayomiLinkRow,
  type SuwayomiLinkStatus,
} from './schema';
import { withWriteLock } from './write-lock';

export type { SuwayomiLinkRow, SuwayomiLinkStatus };

/** The Suwayomi manga a link points at. */
export type SuwayomiLinkTarget = {
  sourceId: string;
  sourceName: string;
  mangaId: number;
  mangaTitle: string;
  mangaUrl: string;
  thumbnailUrl: string | null;
  chapterCount: number | null;
};

export type ProposedLinkInput = SuwayomiLinkTarget & { seriesId: number; score: number };

export async function getLink(seriesId: number): Promise<SuwayomiLinkRow | null> {
  const [row] = await getDb()
    .select()
    .from(suwayomiLinks)
    .where(eq(suwayomiLinks.seriesId, seriesId))
    .limit(1);
  return row ?? null;
}

/** The confirmed link pointing at this Suwayomi manga, if any series is linked to it. */
export async function findLinkByManga(
  sourceId: string,
  mangaId: number,
): Promise<SuwayomiLinkRow | null> {
  const [row] = await getDb()
    .select()
    .from(suwayomiLinks)
    .where(
      and(
        eq(suwayomiLinks.sourceId, sourceId),
        eq(suwayomiLinks.mangaId, mangaId),
        eq(suwayomiLinks.status, 'confirmed'),
      ),
    )
    .orderBy(asc(suwayomiLinks.id))
    .limit(1);
  return row ?? null;
}

/** All links (oldest first), optionally filtered by status. */
export async function listLinks(status?: SuwayomiLinkStatus): Promise<SuwayomiLinkRow[]> {
  return getDb()
    .select()
    .from(suwayomiLinks)
    .where(status ? eq(suwayomiLinks.status, status) : undefined)
    .orderBy(asc(suwayomiLinks.createdAt), asc(suwayomiLinks.id));
}

/**
 * Manga and comic series with no Suwayomi link, or whose proposal was
 * rejected (oldest series first). `rejected` tells the two apart.
 */
export async function listUnlinkedSeries(): Promise<{ series: SeriesRow; rejected: boolean }[]> {
  const rows = await getDb()
    .select({ series, status: suwayomiLinks.status })
    .from(series)
    .leftJoin(suwayomiLinks, eq(suwayomiLinks.seriesId, series.id))
    .where(
      and(
        inArray(series.contentType, ['manga', 'comic']),
        or(isNull(suwayomiLinks.id), eq(suwayomiLinks.status, 'rejected')),
      ),
    )
    .orderBy(asc(series.id));
  return rows.map((r) => ({ series: r.series, rejected: r.status === 'rejected' }));
}

export async function listConfirmedLinks(): Promise<SuwayomiLinkRow[]> {
  return getDb()
    .select()
    .from(suwayomiLinks)
    .where(eq(suwayomiLinks.status, 'confirmed'))
    .orderBy(asc(suwayomiLinks.id));
}

/**
 * Store (or replace) the series' link as `proposed`. Callers must not pass a
 * series whose link is `confirmed` or `rejected`; this function refuses to
 * overwrite those (returns the existing row unchanged).
 */
export async function upsertProposedLink(row: ProposedLinkInput): Promise<SuwayomiLinkRow> {
  return withWriteLock(async () => {
    const db = getDb();
    const [existing] = await db
      .select()
      .from(suwayomiLinks)
      .where(eq(suwayomiLinks.seriesId, row.seriesId))
      .limit(1);
    if (existing && (existing.status === 'confirmed' || existing.status === 'rejected')) {
      return existing;
    }
    const now = new Date();
    const values = {
      sourceId: row.sourceId,
      sourceName: row.sourceName,
      mangaId: row.mangaId,
      mangaTitle: row.mangaTitle,
      mangaUrl: row.mangaUrl,
      thumbnailUrl: row.thumbnailUrl,
      chapterCount: row.chapterCount,
      score: row.score,
      status: 'proposed' as const,
      brokenReason: null,
      confirmedAt: null,
      lastCheckedAt: now,
    };
    const [out] = await db
      .insert(suwayomiLinks)
      .values({ seriesId: row.seriesId, createdAt: now, ...values })
      .onConflictDoUpdate({ target: suwayomiLinks.seriesId, set: { ...values, createdAt: now } })
      .returning();
    return out!;
  });
}

/** Link statuses that can be confirmed as-is (without picking a manga). */
const CONFIRMABLE: ReadonlySet<SuwayomiLinkStatus> = new Set(['proposed', 'rejected']);

export type ConfirmLinkInput = {
  /** Re-point the link at this manga (a manual pick, score null). */
  picked?: SuwayomiLinkTarget;
  /** Required when the series needs the granularity choice (see needsGranularityChoice). */
  switchToChapters?: boolean;
  /** With `switchToChapters: true`: chapters up to this number are covered by volume files. */
  ownedThroughChapter?: number | null;
  /** Without `picked`: the manga the client saw; a different stored one is `proposal-changed`. */
  expectedMangaId?: number;
};

export type ConfirmLinkResult =
  | { kind: 'ok'; link: SuwayomiLinkRow; switched: boolean; needsGranularityChoice: boolean }
  | { kind: 'series-not-found' }
  | { kind: 'no-link' }
  | { kind: 'not-confirmable'; status: SuwayomiLinkStatus }
  | { kind: 'proposal-changed' }
  | { kind: 'needs-granularity-choice'; ownedVolumeFiles: number };

/**
 * Confirm the series' link in one transaction, together with the optional
 * switch to chapter granularity, so a failed check leaves nothing half-done.
 *
 * - Without `picked`, only a `proposed` or `rejected` link can be confirmed.
 * - A volume series with no chapter mapped to a volume needs `switchToChapters`
 *   (`needs-granularity-choice`, with the count of its volume files).
 * - `switchToChapters: true` sets granularity `chapter` and stores
 *   `ownedThroughChapter` (null when omitted).
 */
export async function confirmLinkChecked(
  seriesId: number,
  input: ConfirmLinkInput = {},
): Promise<ConfirmLinkResult> {
  const db = getDb();
  return withWriteLock(() =>
    db.transaction((tx): ConfirmLinkResult => {
      const s = tx
        .select({ id: series.id, granularity: series.granularity })
        .from(series)
        .where(eq(series.id, seriesId))
        .get();
      if (!s) return { kind: 'series-not-found' };

      if (!input.picked) {
        const existing = tx
          .select()
          .from(suwayomiLinks)
          .where(eq(suwayomiLinks.seriesId, seriesId))
          .get();
        if (!existing) return { kind: 'no-link' };
        if (!CONFIRMABLE.has(existing.status)) {
          return { kind: 'not-confirmable', status: existing.status };
        }
        if (input.expectedMangaId !== undefined && existing.mangaId !== input.expectedMangaId) {
          return { kind: 'proposal-changed' };
        }
      }

      let needs = false;
      if (s.granularity === 'volume') {
        const mapped = tx
          .select({ n: count() })
          .from(chapters)
          .where(and(eq(chapters.seriesId, seriesId), isNotNull(chapters.volumeId)))
          .get();
        needs = (mapped?.n ?? 0) === 0;
      }
      if (needs && input.switchToChapters === undefined) {
        const files = tx
          .select({ n: count() })
          .from(libraryFiles)
          .where(and(eq(libraryFiles.seriesId, seriesId), isNotNull(libraryFiles.volumeId)))
          .get();
        return { kind: 'needs-granularity-choice', ownedVolumeFiles: files?.n ?? 0 };
      }

      const now = new Date();
      const switched = needs && input.switchToChapters === true;
      if (switched) {
        tx.update(series)
          .set({
            granularity: 'chapter',
            ownedThroughChapter: input.ownedThroughChapter ?? null,
            updatedAt: now,
          })
          .where(eq(series.id, seriesId))
          .run();
      }

      let link: SuwayomiLinkRow | undefined;
      if (input.picked) {
        const values = {
          ...input.picked,
          score: null,
          status: 'confirmed' as const,
          brokenReason: null,
          confirmedAt: now,
          lastCheckedAt: now,
        };
        link = tx
          .insert(suwayomiLinks)
          .values({ seriesId, createdAt: now, ...values })
          .onConflictDoUpdate({ target: suwayomiLinks.seriesId, set: values })
          .returning()
          .get();
      } else {
        link = tx
          .update(suwayomiLinks)
          .set({ status: 'confirmed', brokenReason: null, confirmedAt: now })
          .where(eq(suwayomiLinks.seriesId, seriesId))
          .returning()
          .get();
      }
      if (!link) return { kind: 'no-link' };
      return { kind: 'ok', link, switched, needsGranularityChoice: needs && !switched };
    }),
  );
}

/**
 * Confirm the series' link, ignoring the granularity choice (callers that
 * already know the series is mappable, and tests). With `picked`, the link is
 * re-pointed at that manga; without it only a `proposed` or `rejected` link is
 * confirmed. Returns null when nothing was confirmed.
 */
export async function confirmLink(
  seriesId: number,
  picked?: SuwayomiLinkTarget,
): Promise<SuwayomiLinkRow | null> {
  const r = await confirmLinkChecked(seriesId, { picked, switchToChapters: false });
  return r.kind === 'ok' ? r.link : null;
}

/** Mark the series' link `rejected`. Returns null when there is no link. */
export async function rejectLink(seriesId: number): Promise<SuwayomiLinkRow | null> {
  return withWriteLock(async () => {
    const [out] = await getDb()
      .update(suwayomiLinks)
      .set({ status: 'rejected', confirmedAt: null })
      .where(eq(suwayomiLinks.seriesId, seriesId))
      .returning();
    return out ?? null;
  });
}

/** Mark the series' link `broken` (the manga can no longer be fetched). */
export async function markLinkBroken(
  seriesId: number,
  reason: string,
): Promise<SuwayomiLinkRow | null> {
  return withWriteLock(async () => {
    const [out] = await getDb()
      .update(suwayomiLinks)
      .set({ status: 'broken', brokenReason: reason, lastCheckedAt: new Date() })
      .where(eq(suwayomiLinks.seriesId, seriesId))
      .returning();
    return out ?? null;
  });
}

/** Remove the series' link. Returns whether a row was deleted. */
export async function deleteLink(seriesId: number): Promise<boolean> {
  return withWriteLock(async () => {
    const rows = await getDb()
      .delete(suwayomiLinks)
      .where(eq(suwayomiLinks.seriesId, seriesId))
      .returning({ id: suwayomiLinks.id });
    return rows.length > 0;
  });
}

/**
 * True when Suwayomi may fetch chapters of `mangaId` for the series: its link
 * is confirmed, still points at that manga, and the series is not excluded by
 * the granularity choice. A release or download from a manga the series is no
 * longer linked to (re-linked, unlinked, broken) must never be grabbed.
 */
export async function isLinkedForGrab(
  s: { id: number; granularity: 'volume' | 'chapter' },
  mangaId: number,
): Promise<boolean> {
  const link = await getLink(s.id);
  if (!link || link.status !== 'confirmed' || link.mangaId !== mangaId) return false;
  return !(await needsGranularityChoice(s));
}

/**
 * Stamp `last_checked_at` after a poll of the link, only while it still points
 * at `mangaId` (a re-link made during the poll stays due).
 */
export async function markLinkPolled(seriesId: number, mangaId: number): Promise<void> {
  await withWriteLock(() =>
    getDb()
      .update(suwayomiLinks)
      .set({ lastCheckedAt: new Date() })
      .where(and(eq(suwayomiLinks.seriesId, seriesId), eq(suwayomiLinks.mangaId, mangaId))),
  );
}

/**
 * True for a volume-granularity series where no chapter is mapped to a volume:
 * Suwayomi chapters could never be bundled into volumes, so confirming a link
 * must ask whether to switch the series to chapters.
 */
export async function needsGranularityChoice(s: {
  id: number;
  granularity: 'volume' | 'chapter';
}): Promise<boolean> {
  if (s.granularity !== 'volume') return false;
  const [row] = await getDb()
    .select({ n: count() })
    .from(chapters)
    .where(and(eq(chapters.seriesId, s.id), isNotNull(chapters.volumeId)));
  return (row?.n ?? 0) === 0;
}
