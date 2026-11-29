/**
 * Convert-to-collection + match-collection DAL.
 *
 * Writes run inside withWriteLock(() => db.transaction(...)) with INLINE sync
 * drizzle calls (.run()/.get()/.all()). withWriteLock is a non-reentrant
 * mutex, so the locked helpers in book-series.ts (createBookSeries, addMember,
 * replaceEntries) MUST NOT be called from inside - that deadlocks. The
 * transaction gives rollback: a mid-way failure leaves nothing half-built.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import type { BookSeriesCandidate } from '@bookkeeprr/types';
import { getDb } from './client';
import { bookSeries, bookSeriesEntries, bookSeriesMembers, series, type SeriesRow } from './schema';
import { withWriteLock } from './write-lock';
import { normalizeSeriesName } from '@/server/integrations/book-series/match';

export type ConvertResult = {
  bookSeriesId: number;
  merged: boolean;
  moved: Array<{ seriesId: number; fromBookSeriesId: number }>;
};

/**
 * Position for a title within a candidate's catalogue: externalRef against the
 * title's known external ids first (isbn/asin/GB volume id/OL id, with the
 * /works/ prefix tolerated), then normalized-title equality. Null when unmatched.
 */
export function assignPosition(
  s: SeriesRow,
  entries: BookSeriesCandidate['entries'],
): number | null {
  const refs = new Set(
    [s.isbn, s.asin, s.googleBooksVolumeId, s.openlibraryId].filter(
      (r): r is string => r != null && r !== '',
    ),
  );
  for (const e of entries) {
    if (!e.externalRef) continue;
    if (refs.has(e.externalRef) || refs.has(e.externalRef.replace(/^\/works\//, ''))) {
      return e.position;
    }
  }
  const title = s.titleEnglish ?? s.titleRomaji ?? s.titleNative;
  if (!title) return null;
  const norm = normalizeSeriesName(title);
  for (const e of entries) {
    if (normalizeSeriesName(e.title) === norm) return e.position;
  }
  return null;
}

/** Entries deduped by externalRef (UNIQUE(bookSeriesId, externalRef) in the schema). */
function dedupeEntries(entries: BookSeriesCandidate['entries']): BookSeriesCandidate['entries'] {
  const seen = new Set<string>();
  return entries.filter((e) => {
    if (e.externalRef == null) return true;
    if (seen.has(e.externalRef)) return false;
    seen.add(e.externalRef);
    return true;
  });
}

/** The `targetBookSeriesId` of a convert names no collection. */
export class BookSeriesTargetNotFound extends Error {
  constructor(id: number) {
    super(`book series ${id} does not exist`);
  }
}

export async function convertToBookSeries(input: {
  seriesIds: number[];
  candidate?: BookSeriesCandidate | null;
  manualName?: string | null;
  /** Merge into this existing collection (metadata untouched). */
  targetBookSeriesId?: number | null;
}): Promise<ConvertResult> {
  const { seriesIds } = input;
  const candidate = input.candidate ?? null;
  const manualName = input.manualName ?? null;
  const targetId = input.targetBookSeriesId ?? null;
  if ([candidate, manualName, targetId].filter((v) => v !== null).length !== 1) {
    throw new Error('exactly one of candidate, manualName or targetBookSeriesId is required');
  }

  const rows = await getDb().select().from(series).where(inArray(series.id, seriesIds));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const id of seriesIds) {
    if (!byId.has(id)) throw new Error(`series ${id} does not exist`);
  }
  const contentTypes = new Set(rows.map((r) => r.contentType));
  if (contentTypes.size > 1) {
    throw new Error('content type mismatch: selection spans multiple content types');
  }
  const contentType = rows[0]!.contentType;
  if (contentType !== 'ebook' && contentType !== 'audiobook') {
    throw new Error(
      'content type mismatch: only ebook and audiobook titles can join a book series',
    );
  }
  if (candidate && candidate.contentType !== contentType) {
    throw new Error('content type mismatch: candidate does not match the selection');
  }

  const db = getDb();
  return withWriteLock(() =>
    db.transaction((tx) => {
      // Merge target: an existing collection already carrying the candidate's
      // identity. Read INSIDE the lock+transaction - two concurrent converts
      // for the same candidate must not both observe "no existing row" and
      // each insert a duplicate collection (book_series has no unique
      // constraint on (external_id, content_type) to catch that at the DB
      // level).
      let existingId: number | null = null;
      if (targetId !== null) {
        const target = tx
          .select({ id: bookSeries.id, contentType: bookSeries.contentType })
          .from(bookSeries)
          .where(eq(bookSeries.id, targetId))
          .get();
        if (!target) throw new BookSeriesTargetNotFound(targetId);
        if (target.contentType !== contentType) {
          throw new Error('content type mismatch: the collection holds another content type');
        }
        existingId = target.id;
      } else if (candidate) {
        const row = tx
          .select({ id: bookSeries.id })
          .from(bookSeries)
          .where(
            and(
              eq(bookSeries.externalId, candidate.externalId),
              eq(bookSeries.contentType, contentType),
            ),
          )
          .limit(1)
          .get();
        existingId = row?.id ?? null;
      }

      let bookSeriesId: number;
      if (existingId !== null && targetId !== null) {
        bookSeriesId = existingId;
      } else if (existingId !== null) {
        bookSeriesId = existingId;
        // A confirmed match overwrites the collection's metadata (the client
        // shows a preview before confirm).
        tx.update(bookSeries)
          .set({
            name: candidate!.name,
            source: candidate!.source,
            externalId: candidate!.externalId,
            coverUrl: candidate!.coverUrl,
            description: candidate!.description,
            totalBooks: candidate!.totalBooks,
            updatedAt: new Date(),
          })
          .where(eq(bookSeries.id, bookSeriesId))
          .run();
      } else {
        const created = tx
          .insert(bookSeries)
          .values(
            candidate
              ? {
                  name: candidate.name,
                  contentType,
                  source: candidate.source,
                  externalId: candidate.externalId,
                  coverUrl: candidate.coverUrl,
                  description: candidate.description,
                  totalBooks: candidate.totalBooks,
                }
              : { name: manualName!, contentType, source: 'manual' as const },
          )
          .returning()
          .get();
        bookSeriesId = created.id;
      }

      const moved: ConvertResult['moved'] = [];
      for (const id of seriesIds) {
        // A title belongs to at most one collection: drop membership elsewhere.
        const others = tx
          .select()
          .from(bookSeriesMembers)
          .where(
            and(
              eq(bookSeriesMembers.seriesId, id),
              ne(bookSeriesMembers.bookSeriesId, bookSeriesId),
            ),
          )
          .all();
        for (const m of others) {
          tx.delete(bookSeriesMembers).where(eq(bookSeriesMembers.id, m.id)).run();
          moved.push({ seriesId: id, fromBookSeriesId: m.bookSeriesId });
        }

        const position = candidate ? assignPosition(byId.get(id)!, candidate.entries) : null;
        tx.update(series).set({ collectionOptOut: false }).where(eq(series.id, id)).run();
        const existingMember = tx
          .select()
          .from(bookSeriesMembers)
          .where(
            and(
              eq(bookSeriesMembers.bookSeriesId, bookSeriesId),
              eq(bookSeriesMembers.seriesId, id),
            ),
          )
          .get();
        if (existingMember) {
          tx.update(bookSeriesMembers)
            .set({ linkSource: 'manual', position: position ?? existingMember.position })
            .where(eq(bookSeriesMembers.id, existingMember.id))
            .run();
        } else {
          tx.insert(bookSeriesMembers)
            .values({ bookSeriesId, seriesId: id, position, linkSource: 'manual' })
            .run();
        }
      }

      if (candidate) {
        tx.delete(bookSeriesEntries).where(eq(bookSeriesEntries.bookSeriesId, bookSeriesId)).run();
        const toInsert = dedupeEntries(candidate.entries);
        if (toInsert.length > 0) {
          tx.insert(bookSeriesEntries)
            .values(
              toInsert.map((e) => ({
                bookSeriesId,
                position: e.position,
                title: e.title,
                externalRef: e.externalRef,
                coverUrl: e.coverUrl,
              })),
            )
            .run();
        }
      }

      return { bookSeriesId, merged: existingId !== null, moved };
    }),
  );
}

/**
 * Stamp an existing collection with a confirmed provider identity: overwrite
 * name/source/externalId/cover/description/totalBooks, replace the catalogue
 * entries, and back-fill member positions - only where position is currently
 * null, so manually-set positions are never touched.
 */
export class BookSeriesIdentityConflict extends Error {
  constructor(public readonly existingBookSeriesId: number) {
    super('another collection already has that provider identity');
  }
}

export async function applyBookSeriesMatch(
  bookSeriesId: number,
  candidate: BookSeriesCandidate,
): Promise<void> {
  const [bs] = await getDb().select().from(bookSeries).where(eq(bookSeries.id, bookSeriesId));
  if (!bs) throw new Error(`book_series ${bookSeriesId} does not exist`);
  if (bs.contentType !== candidate.contentType) {
    throw new Error('content type mismatch: candidate does not match the book series');
  }

  const db = getDb();
  await withWriteLock(() =>
    db.transaction((tx) => {
      // Read member rows INSIDE the lock+transaction, not before it: the
      // back-fill below decides "position is currently null" per row, and a
      // pre-lock read could go stale against a concurrent write that sets a
      // manual position between the read and this transaction - which would
      // wrongly overwrite it. Same reasoning as convertToBookSeries's
      // merge-target lookup.
      const memberRows = tx
        .select({ member: bookSeriesMembers, series })
        .from(bookSeriesMembers)
        .innerJoin(series, eq(series.id, bookSeriesMembers.seriesId))
        .where(eq(bookSeriesMembers.bookSeriesId, bookSeriesId))
        .all();

      const clash = tx
        .select({ id: bookSeries.id })
        .from(bookSeries)
        .where(
          and(
            eq(bookSeries.externalId, candidate.externalId),
            eq(bookSeries.contentType, candidate.contentType),
            ne(bookSeries.id, bookSeriesId),
          ),
        )
        .limit(1)
        .get();
      if (clash) throw new BookSeriesIdentityConflict(clash.id);

      tx.update(bookSeries)
        .set({
          name: candidate.name,
          source: candidate.source,
          externalId: candidate.externalId,
          coverUrl: candidate.coverUrl,
          description: candidate.description,
          totalBooks: candidate.totalBooks,
          updatedAt: new Date(),
        })
        .where(eq(bookSeries.id, bookSeriesId))
        .run();

      tx.delete(bookSeriesEntries).where(eq(bookSeriesEntries.bookSeriesId, bookSeriesId)).run();
      const toInsert = dedupeEntries(candidate.entries);
      if (toInsert.length > 0) {
        tx.insert(bookSeriesEntries)
          .values(
            toInsert.map((e) => ({
              bookSeriesId,
              position: e.position,
              title: e.title,
              externalRef: e.externalRef,
              coverUrl: e.coverUrl,
            })),
          )
          .run();
      }

      for (const m of memberRows) {
        if (m.member.position !== null) continue;
        const position = assignPosition(m.series, candidate.entries);
        if (position === null) continue;
        tx.update(bookSeriesMembers)
          .set({ position })
          .where(eq(bookSeriesMembers.id, m.member.id))
          .run();
      }
    }),
  );
}
