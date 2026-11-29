import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';
import { or, sql } from 'drizzle-orm';
import type { ContentType } from '@/server/content-type';

// NOTE: This membership lookup is approximate — we join by normalized title +
// content type since we don't store external source IDs in every library
// record. This means there can be false positives if two distinct works share
// a title under the same content type. A follow-up (DC2) can introduce an
// ownership index keyed on sourceId to reduce false positives.

/**
 * Returns a Map of "<contentType>::<normalizedTitle>" keys present in the
 * user's library (the `series` table) to the owning series id. When several
 * series share a key the lowest id wins.
 */
export async function findInLib(
  items: Array<{ title: string; contentType: ContentType }>,
): Promise<Map<string, number>> {
  if (items.length === 0) return new Map();

  const normalized = items.map((it) => ({
    key: `${it.contentType}::${it.title.toLowerCase().trim()}`,
    ct: it.contentType,
    norm: it.title.toLowerCase().trim(),
  }));

  const norms = [...new Set(normalized.map((n) => n.norm))];
  const inList = sql.join(
    norms.map((n) => sql`${n}`),
    sql`, `,
  );

  const rows = await getDb()
    .select({
      id: series.id,
      contentType: series.contentType,
      titleEnglish: series.titleEnglish,
      titleRomaji: series.titleRomaji,
      titleNative: series.titleNative,
    })
    .from(series)
    .where(
      // Prefilter on ALL three title columns (not just the first non-null one),
      // so a series stored with an English title still matches a result that
      // carries its romaji or native title.
      or(
        ...[series.titleEnglish, series.titleRomaji, series.titleNative].map(
          (col) => sql`lower(trim(${col})) in (${inList})`,
        ),
      ),
    );

  // Build "<contentType>::<normalizedTitle>" -> lowest owning series id.
  const owned = new Map<string, number>();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    const titles = [r.titleEnglish, r.titleRomaji, r.titleNative].filter(Boolean) as string[];
    for (const t of titles) {
      const key = `${r.contentType}::${t.toLowerCase().trim()}`;
      if (!owned.has(key)) owned.set(key, r.id);
    }
  }

  const out = new Map<string, number>();
  for (const n of normalized) {
    const id = owned.get(n.key);
    if (id !== undefined) out.set(n.key, id);
  }
  return out;
}
