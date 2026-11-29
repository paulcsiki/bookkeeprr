/**
 * How many tracked files would a rename move? Used to prompt "Rename files"
 * after a change that alters where files belong (title, group, templates).
 * Nothing here moves files.
 */
import { eq, inArray } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';
import { listGroups } from '@/server/db/library-groups';
import type { ContentType } from '@/server/content-type';
import { computeRenamePlan } from './rename';

/** Sum of files each series' rename plan would move (a failing plan counts 0). */
export async function countMisplacedFiles(seriesIds: number[]): Promise<number> {
  let total = 0;
  for (const id of new Set(seriesIds)) {
    try {
      total += (await computeRenamePlan(id)).files.length;
    } catch {
      // unknown series or unreadable plan: nothing to prompt for
    }
  }
  return total;
}

/** Series in a group or any of its descendant groups. */
export async function seriesIdsInGroupTree(groupId: number): Promise<number[]> {
  const groups = await listGroups();
  const ids = new Set<number>([groupId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of groups) {
      if (g.parentId !== null && ids.has(g.parentId) && !ids.has(g.id)) {
        ids.add(g.id);
        grew = true;
      }
    }
  }
  const rows = await getDb()
    .select({ id: series.id })
    .from(series)
    .where(inArray(series.groupId, [...ids]));
  return rows.map((r) => r.id);
}

/** Every series of a content type. */
export async function seriesIdsOfContentType(contentType: ContentType): Promise<number[]> {
  const rows = await getDb()
    .select({ id: series.id })
    .from(series)
    .where(eq(series.contentType, contentType));
  return rows.map((r) => r.id);
}
