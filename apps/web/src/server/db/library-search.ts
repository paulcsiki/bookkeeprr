import { and, asc, desc, eq, inArray, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { getDb } from './client';
import {
  bookSeries,
  bookSeriesMembers,
  libraryFiles,
  libraryGroups,
  readingProgress,
  series,
  volumes,
} from './schema';
import { groupCounts, listGroups } from './library-groups';
import { proxiedCoverUrl } from '@/server/images/allowlist';
import type { LibrarySearchResult } from '@/server/openapi/schemas/library';

type SeriesHit = LibrarySearchResult['series'][number];
type CollectionHit = LibrarySearchResult['collections'][number];
type GroupHit = LibrarySearchResult['groups'][number];

/** Escape LIKE wildcards so the query matches literally (ESCAPE '\'). */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Library-wide substring search for the global search palette.
 *
 * SQLite `LIKE` is case-insensitive for ASCII. `LIKE '%q%'` cannot use a
 * b-tree index, but a full scan of a few thousand series rows is well under a
 * millisecond, so no index is added. Per-hit details are fetched in batched
 * `IN (...)` queries bounded by `limit`.
 *
 * `userId` scopes reading progress; null (the system actor) yields no progress.
 */
export async function searchLibrary(
  rawQuery: string,
  opts: { userId: number | null; limit: number },
): Promise<LibrarySearchResult> {
  const query = rawQuery.trim();
  const [seriesHits, collections, groups] = await Promise.all([
    searchSeries(query, opts.userId, opts.limit),
    searchCollections(query, opts.limit),
    searchGroups(query, opts.limit),
  ]);
  return { query, series: seriesHits, collections, groups };
}

function likeAny(pattern: string): (col: SQLWrapper) => SQL {
  return (col) => sql`${col} LIKE ${pattern} ESCAPE '\\'`;
}

/** Pick the field that matched, in display priority order. */
function matchOf(
  query: string,
  title: string,
  alts: (string | null)[],
  author: string | null,
): { field: 'title' | 'altTitle' | 'author'; text: string } {
  const q = query.toLowerCase();
  if (title.toLowerCase().includes(q)) return { field: 'title', text: title };
  for (const alt of alts) {
    if (alt && alt !== title && alt.toLowerCase().includes(q))
      return { field: 'altTitle', text: alt };
  }
  if (author && author.toLowerCase().includes(q)) return { field: 'author', text: author };
  // SQL matched on something JS case folding disagrees with; fall back to title.
  return { field: 'title', text: title };
}

async function searchSeries(
  query: string,
  userId: number | null,
  limit: number,
): Promise<SeriesHit[]> {
  const db = getDb();
  const esc = escapeLike(query);
  const like = likeAny(`%${esc}%`);
  const title = sql`coalesce(${series.titleEnglish}, ${series.titleRomaji}, ${series.titleNative}, '')`;
  const rank = sql<number>`case
    when lower(${title}) = lower(${query}) then 0
    when ${title} LIKE ${`${esc}%`} ESCAPE '\\' then 1
    when ${title} LIKE ${`%${esc}%`} ESCAPE '\\' then 2
    when ${series.author} LIKE ${`%${esc}%`} ESCAPE '\\'
      and not (coalesce(${series.titleEnglish}, '') LIKE ${`%${esc}%`} ESCAPE '\\'
        or coalesce(${series.titleRomaji}, '') LIKE ${`%${esc}%`} ESCAPE '\\'
        or coalesce(${series.titleNative}, '') LIKE ${`%${esc}%`} ESCAPE '\\') then 4
    else 3 end`;

  const rows = await db
    .select({
      id: series.id,
      titleEnglish: series.titleEnglish,
      titleRomaji: series.titleRomaji,
      titleNative: series.titleNative,
      author: series.author,
      contentType: series.contentType,
      coverUrl: series.coverUrl,
      totalVolumes: series.totalVolumes,
      groupId: series.groupId,
      groupName: libraryGroups.name,
    })
    .from(series)
    .leftJoin(libraryGroups, eq(series.groupId, libraryGroups.id))
    .where(
      sql`(${like(series.titleEnglish)} or ${like(series.titleRomaji)} or ${like(series.titleNative)} or ${like(series.author)})`,
    )
    .orderBy(asc(rank), sql`lower(${title})`, asc(series.id))
    .limit(limit);
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const [volumeRows, ownedRows, resumes] = await Promise.all([
    db
      .select({ seriesId: volumes.seriesId, total: sql<number>`count(*)` })
      .from(volumes)
      .where(inArray(volumes.seriesId, ids))
      .groupBy(volumes.seriesId),
    db
      .select({ seriesId: volumes.seriesId, owned: sql<number>`count(distinct ${volumes.id})` })
      .from(libraryFiles)
      .innerJoin(volumes, eq(libraryFiles.volumeId, volumes.id))
      .where(inArray(volumes.seriesId, ids))
      .groupBy(volumes.seriesId),
    userId === null ? Promise.resolve(new Map()) : resumeBySeries(userId, ids),
  ]);
  const volumeTotals = new Map(volumeRows.map((r) => [r.seriesId, Number(r.total)]));
  const owned = new Map(ownedRows.map((r) => [r.seriesId, Number(r.owned)]));

  return rows.map((r) => {
    const display = r.titleEnglish ?? r.titleRomaji ?? r.titleNative ?? `Series #${r.id}`;
    const m = matchOf(query, display, [r.titleEnglish, r.titleRomaji, r.titleNative], r.author);
    const resume = (resumes as Map<number, { readableKey: string; position: number }>).get(r.id);
    return {
      id: r.id,
      title: display,
      contentType: r.contentType,
      coverUrl: proxiedCoverUrl(r.coverUrl),
      author: r.author,
      matchedField: m.field,
      matchedText: m.text,
      owned: owned.get(r.id) ?? 0,
      total: r.totalVolumes && r.totalVolumes > 0 ? r.totalVolumes : (volumeTotals.get(r.id) ?? 0),
      groupId: r.groupId,
      groupName: r.groupName ?? null,
      progressPercent: resume ? Math.round(Math.max(0, Math.min(1, resume.position)) * 100) : null,
      resume: resume ?? null,
    };
  });
}

/**
 * The readable to resume per series (same rule as getSeriesResume): the most
 * recently touched readable that no device finished and whose furthest
 * position is in (0, 0.999).
 */
async function resumeBySeries(
  userId: number,
  seriesIds: number[],
): Promise<Map<number, { readableKey: string; position: number }>> {
  const rows = await getDb()
    .select({
      seriesId: readingProgress.seriesId,
      readableKey: readingProgress.readableKey,
      position: readingProgress.position,
      finished: readingProgress.finished,
    })
    .from(readingProgress)
    .where(and(eq(readingProgress.userId, userId), inArray(readingProgress.seriesId, seriesIds)))
    .orderBy(desc(readingProgress.updatedAt));
  const agg = new Map<string, { seriesId: number; maxPos: number; finished: boolean }>();
  for (const r of rows) {
    const cur = agg.get(r.readableKey);
    if (!cur)
      agg.set(r.readableKey, { seriesId: r.seriesId, maxPos: r.position, finished: r.finished });
    else {
      cur.maxPos = Math.max(cur.maxPos, r.position);
      cur.finished = cur.finished || r.finished;
    }
  }
  const out = new Map<number, { readableKey: string; position: number }>();
  // Map iteration keeps insertion order (newest first), so the first
  // qualifying readable per series wins.
  for (const [readableKey, v] of agg) {
    if (out.has(v.seriesId)) continue;
    if (!v.finished && v.maxPos > 0 && v.maxPos < 0.999) {
      out.set(v.seriesId, { readableKey, position: v.maxPos });
    }
  }
  return out;
}

async function searchCollections(query: string, limit: number): Promise<CollectionHit[]> {
  const db = getDb();
  const esc = escapeLike(query);
  const pat = `%${esc}%`;
  const memberAuthorMatch = sql`exists (
    select 1 from ${bookSeriesMembers}
    inner join ${series} on ${series.id} = ${bookSeriesMembers.seriesId}
    where ${bookSeriesMembers.bookSeriesId} = ${bookSeries.id}
      and ${series.author} LIKE ${pat} ESCAPE '\\')`;
  const rank = sql<number>`case
    when lower(${bookSeries.name}) = lower(${query}) then 0
    when ${bookSeries.name} LIKE ${`${esc}%`} ESCAPE '\\' then 1
    when ${bookSeries.name} LIKE ${pat} ESCAPE '\\' then 2
    else 3 end`;
  const rows = await db
    .select({
      id: bookSeries.id,
      name: bookSeries.name,
      contentType: bookSeries.contentType,
      coverUrl: bookSeries.coverUrl,
      totalBooks: bookSeries.totalBooks,
    })
    .from(bookSeries)
    .where(sql`(${bookSeries.name} LIKE ${pat} ESCAPE '\\' or ${memberAuthorMatch})`)
    .orderBy(asc(rank), sql`lower(${bookSeries.name})`, asc(bookSeries.id))
    .limit(limit);
  if (rows.length === 0) return [];

  const members = await db
    .select({
      bookSeriesId: bookSeriesMembers.bookSeriesId,
      author: series.author,
      coverUrl: series.coverUrl,
    })
    .from(bookSeriesMembers)
    .innerJoin(series, eq(series.id, bookSeriesMembers.seriesId))
    .where(
      inArray(
        bookSeriesMembers.bookSeriesId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(sql`coalesce(${bookSeriesMembers.position}, 1e9)`), asc(bookSeriesMembers.id));
  const byCollection = new Map<number, { author: string | null; coverUrl: string | null }[]>();
  for (const m of members) {
    const list = byCollection.get(m.bookSeriesId) ?? [];
    list.push({ author: m.author, coverUrl: m.coverUrl });
    byCollection.set(m.bookSeriesId, list);
  }

  const q = query.toLowerCase();
  return rows.map((r) => {
    const list = byCollection.get(r.id) ?? [];
    const nameMatch = r.name.toLowerCase().includes(q);
    const matchedAuthor = list.find((m) => m.author?.toLowerCase().includes(q))?.author ?? null;
    const author = matchedAuthor ?? list.find((m) => m.author)?.author ?? null;
    const cover = r.coverUrl ?? list.find((m) => m.coverUrl)?.coverUrl ?? null;
    return {
      id: r.id,
      name: r.name,
      contentType: r.contentType,
      coverUrl: proxiedCoverUrl(cover),
      author,
      matchedField: nameMatch || !matchedAuthor ? ('title' as const) : ('author' as const),
      matchedText: nameMatch || !matchedAuthor ? r.name : matchedAuthor,
      memberCount: list.length,
      totalBooks: r.totalBooks,
    };
  });
}

async function searchGroups(query: string, limit: number): Promise<GroupHit[]> {
  const esc = escapeLike(query);
  const pat = `%${esc}%`;
  const rank = sql<number>`case
    when lower(${libraryGroups.name}) = lower(${query}) then 0
    when ${libraryGroups.name} LIKE ${`${esc}%`} ESCAPE '\\' then 1
    else 2 end`;
  const rows = await getDb()
    .select({ id: libraryGroups.id })
    .from(libraryGroups)
    .where(sql`${libraryGroups.name} LIKE ${pat} ESCAPE '\\'`)
    .orderBy(asc(rank), sql`lower(${libraryGroups.name})`, asc(libraryGroups.id))
    .limit(limit);
  if (rows.length === 0) return [];

  // Paths + recursive counts need the whole (small) tree.
  const [all, counts] = await Promise.all([listGroups(), groupCounts()]);
  const byId = new Map(all.map((g) => [g.id, g]));
  const pathOf = (id: number): string => {
    const parts: string[] = [];
    let cursor: number | null = id;
    while (cursor !== null) {
      const g = byId.get(cursor);
      if (!g) break;
      parts.unshift(g.name);
      cursor = g.parentId;
    }
    return parts.join(' / ');
  };
  return rows.flatMap((r) => {
    const g = byId.get(r.id);
    if (!g) return [];
    return [
      {
        id: g.id,
        name: g.name,
        path: pathOf(g.id),
        seriesCount: counts.get(g.id)?.seriesCount ?? 0,
        subgroupCount: counts.get(g.id)?.subgroupCount ?? 0,
      },
    ];
  });
}
