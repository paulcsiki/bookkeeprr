import { and, eq, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';

export type LibraryMatch = { seriesId: number; title: string; kind: 'id' | 'title' };

export type LibraryMatchCandidate = {
  contentType: 'manga' | 'comic';
  title: string;
  anilistId?: number | null;
  malId?: number | null;
  mangadexId?: string | null;
  comicvineId?: number | null;
};

const matchTitle = (r: {
  titleEnglish: string | null;
  titleRomaji: string | null;
  titleNative: string | null;
}): string => r.titleEnglish ?? r.titleRomaji ?? r.titleNative ?? '';

/**
 * The library series (same content type) a metadata candidate already is: a
 * shared provider id wins (`kind: 'id'`); otherwise a case-insensitive,
 * trimmed title match against the English, romaji or native title.
 */
export async function matchLibrary(c: LibraryMatchCandidate): Promise<LibraryMatch | null> {
  const db = getDb();
  const columns = {
    id: series.id,
    titleEnglish: series.titleEnglish,
    titleRomaji: series.titleRomaji,
    titleNative: series.titleNative,
  };

  const idConds: SQL[] = [];
  if (c.anilistId != null) idConds.push(eq(series.anilistId, c.anilistId));
  if (c.malId != null) idConds.push(eq(series.malId, c.malId));
  if (c.mangadexId != null) idConds.push(eq(series.mangadexId, c.mangadexId));
  if (c.comicvineId != null) idConds.push(eq(series.comicvineId, c.comicvineId));
  if (idConds.length > 0) {
    const [row] = await db
      .select(columns)
      .from(series)
      .where(and(eq(series.contentType, c.contentType), or(...idConds)))
      .orderBy(series.id)
      .limit(1);
    if (row) return { seriesId: row.id, title: matchTitle(row), kind: 'id' };
  }

  const norm = c.title.trim().toLowerCase();
  if (norm === '') return null;
  const [row] = await db
    .select(columns)
    .from(series)
    .where(
      and(
        eq(series.contentType, c.contentType),
        or(
          sql`lower(trim(${series.titleEnglish})) = ${norm}`,
          sql`lower(trim(${series.titleRomaji})) = ${norm}`,
          sql`lower(trim(${series.titleNative})) = ${norm}`,
        ),
      ),
    )
    .orderBy(series.id)
    .limit(1);
  return row ? { seriesId: row.id, title: matchTitle(row), kind: 'title' } : null;
}
