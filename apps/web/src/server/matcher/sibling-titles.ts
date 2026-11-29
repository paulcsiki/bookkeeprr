import { and, eq, inArray, ne } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { bookSeriesEntries, bookSeriesMembers, series } from '@/server/db/schema';

/**
 * Titles of the other books in every book series this title belongs to: the
 * member titles in the library plus the known entries. The matcher uses them
 * to keep a sequel ("Dune Messiah") from matching its first book ("Dune").
 * Empty for a title outside any book series.
 */
export async function siblingBookTitles(seriesId: number): Promise<string[]> {
  const db = getDb();
  const memberships = await db
    .select({ bookSeriesId: bookSeriesMembers.bookSeriesId, position: bookSeriesMembers.position })
    .from(bookSeriesMembers)
    .where(eq(bookSeriesMembers.seriesId, seriesId));
  if (memberships.length === 0) return [];
  const ids = memberships.map((m) => m.bookSeriesId);
  const members = await db
    .select({ en: series.titleEnglish, ro: series.titleRomaji })
    .from(bookSeriesMembers)
    .innerJoin(series, eq(bookSeriesMembers.seriesId, series.id))
    .where(
      and(inArray(bookSeriesMembers.bookSeriesId, ids), ne(bookSeriesMembers.seriesId, seriesId)),
    );
  const entries = await db
    .select({
      title: bookSeriesEntries.title,
      bookSeriesId: bookSeriesEntries.bookSeriesId,
      position: bookSeriesEntries.position,
    })
    .from(bookSeriesEntries)
    .where(inArray(bookSeriesEntries.bookSeriesId, ids));
  const out = new Set<string>();
  for (const m of members) {
    if (m.en) out.add(m.en);
    if (m.ro) out.add(m.ro);
  }
  // The provider entry at this book's own position is the book itself (often
  // with a longer title, "Project Hail Mary: A Novel"), not a sibling.
  const own = new Map(memberships.map((m) => [m.bookSeriesId, m.position]));
  for (const e of entries) {
    const pos = own.get(e.bookSeriesId);
    if (pos != null && e.position === pos) continue;
    out.add(e.title);
  }
  return [...out];
}
