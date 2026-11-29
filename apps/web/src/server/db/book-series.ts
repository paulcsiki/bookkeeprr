import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { ContentType } from '@bookkeeprr/types/pure';
import { getDb } from './client';
import {
  bookSeries,
  bookSeriesMembers,
  bookSeriesEntries,
  series,
  libraryFiles,
  type BookSeriesRow,
  type BookSeriesMemberRow,
  type BookSeriesEntryRow,
  type SeriesRow,
} from './schema';
import { withWriteLock } from './write-lock';

export type BookSeriesMemberWithSeries = {
  member: BookSeriesMemberRow;
  series: SeriesRow;
  /** True when the member series has ≥1 library file — i.e. an actually-owned,
   *  readable book rather than a monitored-but-undownloaded placeholder. */
  hasFiles: boolean;
};
export type BookSeriesDetail = {
  bookSeries: BookSeriesRow;
  members: BookSeriesMemberWithSeries[];
  entries: BookSeriesEntryRow[];
};

export async function createBookSeries(input: {
  name: string;
  contentType: ContentType;
  source: BookSeriesRow['source'];
  description?: string | null;
  coverUrl?: string | null;
  totalBooks?: number | null;
  externalId?: string | null;
  externalIdsJson?: string | null;
}): Promise<BookSeriesRow> {
  return withWriteLock(async () => {
    const [row] = await getDb()
      .insert(bookSeries)
      .values({
        name: input.name,
        contentType: input.contentType,
        source: input.source,
        description: input.description ?? null,
        coverUrl: input.coverUrl ?? null,
        totalBooks: input.totalBooks ?? null,
        externalId: input.externalId ?? null,
        externalIdsJson: input.externalIdsJson ?? null,
      })
      .returning();
    if (!row) throw new Error('createBookSeries: insert returned no row');
    return row;
  });
}

export async function getBookSeries(id: number): Promise<BookSeriesDetail | null> {
  const [bs] = await getDb().select().from(bookSeries).where(eq(bookSeries.id, id));
  if (!bs) return null;
  const memberRows = await getDb()
    .select({ member: bookSeriesMembers, series })
    .from(bookSeriesMembers)
    .innerJoin(series, eq(series.id, bookSeriesMembers.seriesId))
    .where(eq(bookSeriesMembers.bookSeriesId, id));
  memberRows.sort((a, b) => {
    const pa = a.member.position ?? Number.POSITIVE_INFINITY;
    const pb = b.member.position ?? Number.POSITIVE_INFINITY;
    return pa !== pb ? pa - pb : a.series.id - b.series.id;
  });
  // Which member series actually own ≥1 file. "owned" in the merged view
  // requires a real file, not just a linked series row — a monitored book with
  // no download yet is not owned. One batched query, no N+1.
  const memberSeriesIds = memberRows.map((m) => m.series.id);
  const seriesWithFiles = memberSeriesIds.length
    ? await getDb()
        .select({ seriesId: libraryFiles.seriesId })
        .from(libraryFiles)
        .where(inArray(libraryFiles.seriesId, memberSeriesIds))
        .groupBy(libraryFiles.seriesId)
    : [];
  const ownedSet = new Set(seriesWithFiles.map((r) => r.seriesId));
  const members: BookSeriesMemberWithSeries[] = memberRows.map((m) => ({
    ...m,
    hasFiles: ownedSet.has(m.series.id),
  }));
  const entries = await getDb()
    .select()
    .from(bookSeriesEntries)
    .where(eq(bookSeriesEntries.bookSeriesId, id))
    .orderBy(asc(bookSeriesEntries.position));
  return { bookSeries: bs, members, entries };
}

export async function listBookSeries(
  opts: { contentType?: ContentType } = {},
): Promise<Array<BookSeriesRow & { memberCount: number }>> {
  const rows = opts.contentType
    ? await getDb().select().from(bookSeries).where(eq(bookSeries.contentType, opts.contentType))
    : await getDb().select().from(bookSeries);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const counts = await getDb()
    .select({ id: bookSeriesMembers.bookSeriesId, c: sql<number>`count(*)` })
    .from(bookSeriesMembers)
    .where(inArray(bookSeriesMembers.bookSeriesId, ids))
    .groupBy(bookSeriesMembers.bookSeriesId);
  const byId = new Map(counts.map((c) => [c.id, Number(c.c)]));

  // For sagas whose own coverUrl is null, fall back to the first member's
  // series.coverUrl (same ordering getBookSeries uses: position nulls-last,
  // then series.id ascending). One batched query — no N+1.
  const nullCoverIds = rows.filter((r) => r.coverUrl === null).map((r) => r.id);
  const firstMemberCover = new Map<number, string | null>();
  if (nullCoverIds.length > 0) {
    // Fetch all members for the null-cover sagas with their covers, then pick
    // the first one per saga in application code (replicating the sort used in
    // getBookSeries: position nulls-last, then series.id).
    const memberRows = await getDb()
      .select({
        bookSeriesId: bookSeriesMembers.bookSeriesId,
        position: bookSeriesMembers.position,
        seriesId: series.id,
        coverUrl: series.coverUrl,
      })
      .from(bookSeriesMembers)
      .innerJoin(series, eq(series.id, bookSeriesMembers.seriesId))
      .where(inArray(bookSeriesMembers.bookSeriesId, nullCoverIds));

    // Group by bookSeriesId and sort to find the first member.
    const grouped = new Map<number, typeof memberRows>();
    for (const m of memberRows) {
      const arr = grouped.get(m.bookSeriesId) ?? [];
      arr.push(m);
      grouped.set(m.bookSeriesId, arr);
    }
    for (const [bsId, members] of grouped) {
      members.sort((a, b) => {
        const pa = a.position ?? Number.POSITIVE_INFINITY;
        const pb = b.position ?? Number.POSITIVE_INFINITY;
        return pa !== pb ? pa - pb : a.seriesId - b.seriesId;
      });
      firstMemberCover.set(bsId, members[0]?.coverUrl ?? null);
    }
  }

  return rows.map((r) => ({
    ...r,
    coverUrl: r.coverUrl ?? firstMemberCover.get(r.id) ?? null,
    memberCount: byId.get(r.id) ?? 0,
  }));
}

export async function listAllMemberships(): Promise<
  Array<{ bookSeriesId: number; seriesId: number }>
> {
  const rows = await getDb()
    .select({ bookSeriesId: bookSeriesMembers.bookSeriesId, seriesId: bookSeriesMembers.seriesId })
    .from(bookSeriesMembers);
  return rows;
}

/** Every collection membership of one title (normally at most one). */
export async function listMembershipsForTitle(
  seriesId: number,
): Promise<Array<{ bookSeriesId: number; linkSource: 'manual' | 'auto' }>> {
  const rows = await getDb()
    .select({
      bookSeriesId: bookSeriesMembers.bookSeriesId,
      linkSource: bookSeriesMembers.linkSource,
    })
    .from(bookSeriesMembers)
    .where(eq(bookSeriesMembers.seriesId, seriesId));
  return rows.map((r) => ({
    bookSeriesId: r.bookSeriesId,
    linkSource: r.linkSource === 'manual' ? 'manual' : 'auto',
  }));
}

export async function getBookSeriesForTitle(
  seriesId: number,
): Promise<(BookSeriesRow & { memberCount: number }) | null> {
  const [m] = await getDb()
    .select()
    .from(bookSeriesMembers)
    .where(eq(bookSeriesMembers.seriesId, seriesId))
    .limit(1);
  if (!m) return null;
  const [bs] = await getDb().select().from(bookSeries).where(eq(bookSeries.id, m.bookSeriesId));
  if (!bs) return null;
  const [countRow] = await getDb()
    .select({ c: sql<number>`count(*)` })
    .from(bookSeriesMembers)
    .where(eq(bookSeriesMembers.bookSeriesId, m.bookSeriesId));
  return { ...bs, memberCount: Number(countRow?.c ?? 0) };
}

/** The collection a title belongs to, with its position and how it got there. */
export async function getMembershipForTitle(seriesId: number): Promise<{
  id: number;
  name: string;
  position: number | null;
  linkSource: 'manual' | 'auto';
} | null> {
  const [row] = await getDb()
    .select({
      id: bookSeries.id,
      name: bookSeries.name,
      position: bookSeriesMembers.position,
      linkSource: bookSeriesMembers.linkSource,
    })
    .from(bookSeriesMembers)
    .innerJoin(bookSeries, eq(bookSeries.id, bookSeriesMembers.bookSeriesId))
    .where(eq(bookSeriesMembers.seriesId, seriesId))
    .limit(1);
  if (!row) return null;
  return { ...row, linkSource: row.linkSource === 'manual' ? 'manual' : 'auto' };
}

export async function addMember(
  bookSeriesId: number,
  seriesId: number,
  opts: { position?: number | null; linkSource: 'manual' | 'auto' },
): Promise<void> {
  return withWriteLock(async () => {
    const [bs] = await getDb().select().from(bookSeries).where(eq(bookSeries.id, bookSeriesId));
    if (!bs) throw new Error(`book_series ${bookSeriesId} does not exist`);
    const [s] = await getDb().select().from(series).where(eq(series.id, seriesId));
    if (!s) throw new Error(`series ${seriesId} does not exist`);
    if (s.contentType !== bs.contentType) throw new Error('content type mismatch');
    if (opts.linkSource === 'manual' && s.collectionOptOut) {
      await getDb().update(series).set({ collectionOptOut: false }).where(eq(series.id, seriesId));
    }
    const [existing] = await getDb()
      .select()
      .from(bookSeriesMembers)
      .where(
        and(
          eq(bookSeriesMembers.bookSeriesId, bookSeriesId),
          eq(bookSeriesMembers.seriesId, seriesId),
        ),
      );
    if (existing) {
      // Never downgrade manual→auto; also do not overwrite a manually-set
      // position from an auto call — only a manual call may change position.
      const linkSource = existing.linkSource === 'manual' ? 'manual' : opts.linkSource;
      const position =
        existing.linkSource === 'manual' && opts.linkSource === 'auto'
          ? existing.position
          : opts.position !== undefined
            ? opts.position
            : existing.position;
      await getDb()
        .update(bookSeriesMembers)
        .set({ position, linkSource })
        .where(eq(bookSeriesMembers.id, existing.id));
      return;
    }
    await getDb()
      .insert(bookSeriesMembers)
      .values({
        bookSeriesId,
        seriesId,
        position: opts.position ?? null,
        linkSource: opts.linkSource,
      });
  });
}

/**
 * Manual assign that MOVES the title: in one locked transaction, validate,
 * drop the title's membership in every other collection, then upsert the
 * (collection, title) row as `manual`. A title lives in one collection.
 * Returns the collections it was moved out of (empty when it was in none, or
 * already in this one). Throws the same errors as addMember, before any write.
 */
export async function assignMemberMoving(
  bookSeriesId: number,
  seriesId: number,
  position: number | null,
): Promise<{ movedFrom: number[] }> {
  const db = getDb();
  return withWriteLock(async () =>
    db.transaction((tx) => {
      const bs = tx.select().from(bookSeries).where(eq(bookSeries.id, bookSeriesId)).get();
      if (!bs) throw new Error(`book_series ${bookSeriesId} does not exist`);
      const s = tx.select().from(series).where(eq(series.id, seriesId)).get();
      if (!s) throw new Error(`series ${seriesId} does not exist`);
      if (s.contentType !== bs.contentType) throw new Error('content type mismatch');
      if (s.collectionOptOut) {
        tx.update(series).set({ collectionOptOut: false }).where(eq(series.id, seriesId)).run();
      }

      const rows = tx
        .select()
        .from(bookSeriesMembers)
        .where(eq(bookSeriesMembers.seriesId, seriesId))
        .all();
      const movedFrom = rows
        .filter((r) => r.bookSeriesId !== bookSeriesId)
        .map((r) => r.bookSeriesId);
      if (movedFrom.length > 0) {
        tx.delete(bookSeriesMembers)
          .where(
            and(
              eq(bookSeriesMembers.seriesId, seriesId),
              inArray(bookSeriesMembers.bookSeriesId, movedFrom),
            ),
          )
          .run();
      }
      const existing = rows.find((r) => r.bookSeriesId === bookSeriesId);
      if (existing) {
        tx.update(bookSeriesMembers)
          .set({ position, linkSource: 'manual' })
          .where(eq(bookSeriesMembers.id, existing.id))
          .run();
      } else {
        tx.insert(bookSeriesMembers)
          .values({ bookSeriesId, seriesId, position, linkSource: 'manual' })
          .run();
      }
      return { movedFrom };
    }),
  );
}

/**
 * Auto-detection placement, atomic with the checks it depends on: in one locked
 * transaction, skip when the title is opted out or manually placed in another
 * collection, otherwise drop its other memberships and upsert this one as
 * `auto` (never downgrading a manual link). Returns whether it was placed.
 */
export async function placeMemberAuto(
  bookSeriesId: number,
  seriesId: number,
  position: number | null,
): Promise<boolean> {
  const db = getDb();
  return withWriteLock(async () =>
    db.transaction((tx) => {
      const s = tx.select().from(series).where(eq(series.id, seriesId)).get();
      if (!s || s.collectionOptOut) return false;
      const rows = tx
        .select()
        .from(bookSeriesMembers)
        .where(eq(bookSeriesMembers.seriesId, seriesId))
        .all();
      if (rows.some((r) => r.linkSource === 'manual' && r.bookSeriesId !== bookSeriesId)) {
        return false;
      }
      const others = rows.filter((r) => r.bookSeriesId !== bookSeriesId).map((r) => r.bookSeriesId);
      if (others.length > 0) {
        tx.delete(bookSeriesMembers)
          .where(
            and(
              eq(bookSeriesMembers.seriesId, seriesId),
              inArray(bookSeriesMembers.bookSeriesId, others),
            ),
          )
          .run();
      }
      const existing = rows.find((r) => r.bookSeriesId === bookSeriesId);
      if (existing) {
        if (existing.linkSource !== 'manual') {
          tx.update(bookSeriesMembers)
            .set({ position })
            .where(eq(bookSeriesMembers.id, existing.id))
            .run();
        }
      } else {
        tx.insert(bookSeriesMembers)
          .values({ bookSeriesId, seriesId, position, linkSource: 'auto' })
          .run();
      }
      return true;
    }),
  );
}

/** A user removes a title from a collection: unassign and stop auto-detection
 *  from putting it back. */
export async function removeMemberByUser(bookSeriesId: number, seriesId: number): Promise<void> {
  await removeMember(bookSeriesId, seriesId);
  await withWriteLock(() =>
    getDb().update(series).set({ collectionOptOut: true }).where(eq(series.id, seriesId)),
  );
}

export async function removeMember(bookSeriesId: number, seriesId: number): Promise<void> {
  await withWriteLock(() =>
    getDb()
      .delete(bookSeriesMembers)
      .where(
        and(
          eq(bookSeriesMembers.bookSeriesId, bookSeriesId),
          eq(bookSeriesMembers.seriesId, seriesId),
        ),
      ),
  );
}

export async function setMemberPosition(
  bookSeriesId: number,
  seriesId: number,
  position: number | null,
): Promise<void> {
  await withWriteLock(() =>
    getDb()
      .update(bookSeriesMembers)
      .set({ position })
      .where(
        and(
          eq(bookSeriesMembers.bookSeriesId, bookSeriesId),
          eq(bookSeriesMembers.seriesId, seriesId),
        ),
      ),
  );
}

export async function updateBookSeries(
  id: number,
  patch: Partial<
    Pick<
      BookSeriesRow,
      'name' | 'description' | 'coverUrl' | 'totalBooks' | 'externalId' | 'externalIdsJson'
    >
  >,
): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  await withWriteLock(() =>
    getDb()
      .update(bookSeries)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(bookSeries.id, id)),
  );
}

/**
 * Delete a collection. Members grouped automatically are opted out of
 * auto-detection (as when a user removes a single title) so the next detect
 * run does not rebuild the collection; manual members just become standalone.
 */
export async function deleteBookSeries(id: number): Promise<void> {
  const db = getDb();
  await withWriteLock(() =>
    db.transaction((tx) => {
      const autoIds = tx
        .select({ seriesId: bookSeriesMembers.seriesId })
        .from(bookSeriesMembers)
        .where(
          and(eq(bookSeriesMembers.bookSeriesId, id), eq(bookSeriesMembers.linkSource, 'auto')),
        )
        .all()
        .map((r) => r.seriesId);
      if (autoIds.length > 0) {
        tx.update(series).set({ collectionOptOut: true }).where(inArray(series.id, autoIds)).run();
      }
      tx.delete(bookSeries).where(eq(bookSeries.id, id)).run();
    }),
  );
}

export async function replaceEntries(
  bookSeriesId: number,
  entries: Array<{
    position?: number | null;
    title: string;
    externalRef?: string | null;
    coverUrl?: string | null;
  }>,
): Promise<void> {
  return withWriteLock(async () => {
    await getDb().delete(bookSeriesEntries).where(eq(bookSeriesEntries.bookSeriesId, bookSeriesId));
    if (entries.length === 0) return;
    await getDb()
      .insert(bookSeriesEntries)
      .values(
        entries.map((e) => ({
          bookSeriesId,
          position: e.position ?? null,
          title: e.title,
          externalRef: e.externalRef ?? null,
          coverUrl: e.coverUrl ?? null,
        })),
      );
  });
}
