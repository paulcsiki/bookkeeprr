import { and, asc, eq } from 'drizzle-orm';
import type { ReaderBookmark } from '@bookkeeprr/types';
import { getDb } from './client';
import { readerBookmarks, type ReaderBookmarkRow } from './schema';
import { withWriteLock } from './write-lock';

export type CreateBookmarkInput = {
  userId: number;
  readableKey: string;
  position: number;
  locator?: unknown;
  label: string;
  excerpt?: string | null;
  note?: string | null;
  deviceName?: string | null;
};

/** Serialize a row into the wire shape shared with the mobile app. */
export function toReaderBookmark(row: ReaderBookmarkRow): ReaderBookmark {
  let locator: ReaderBookmark['locator'];
  try {
    locator = JSON.parse(row.locatorJson) as ReaderBookmark['locator'];
  } catch {
    locator = null;
  }
  return {
    id: row.id,
    readableKey: row.readableKey,
    position: row.position,
    locator,
    label: row.label,
    excerpt: row.excerpt ?? null,
    note: row.note ?? null,
    deviceName: row.deviceName ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A user's bookmarks for one readable, in reading order (position, then age). */
export async function listBookmarks(
  userId: number,
  readableKey: string,
): Promise<ReaderBookmarkRow[]> {
  return getDb()
    .select()
    .from(readerBookmarks)
    .where(and(eq(readerBookmarks.userId, userId), eq(readerBookmarks.readableKey, readableKey)))
    .orderBy(asc(readerBookmarks.position), asc(readerBookmarks.id));
}

export async function createBookmark(input: CreateBookmarkInput): Promise<ReaderBookmarkRow> {
  return withWriteLock(async () => {
    const rows = await getDb()
      .insert(readerBookmarks)
      .values({
        userId: input.userId,
        readableKey: input.readableKey,
        position: input.position,
        locatorJson: JSON.stringify(input.locator ?? null),
        label: input.label,
        excerpt: input.excerpt ?? null,
        note: input.note ?? null,
        deviceName: input.deviceName ?? null,
        createdAt: new Date(),
      })
      .returning();
    return rows[0]!;
  });
}

/**
 * Delete one of the user's bookmarks. Scoped by user AND readable so an id
 * belonging to someone else (or to another book) is never touched. Returns
 * whether a row was removed.
 */
export async function deleteBookmark(
  userId: number,
  readableKey: string,
  id: number,
): Promise<boolean> {
  return withWriteLock(async () => {
    const rows = await getDb()
      .delete(readerBookmarks)
      .where(
        and(
          eq(readerBookmarks.id, id),
          eq(readerBookmarks.userId, userId),
          eq(readerBookmarks.readableKey, readableKey),
        ),
      )
      .returning({ id: readerBookmarks.id });
    return rows.length > 0;
  });
}
