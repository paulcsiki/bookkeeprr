/**
 * Library-group placement for series created by an import.
 *
 * - flat: every new series goes into the target group (null = library root).
 * - mirror: the series folder's path relative to the scan root, minus the
 *   series folder itself, becomes nested groups under the target (created on
 *   demand). Series folders directly at the scan root, and folders outside it,
 *   land in the target itself.
 *
 * Shared by Library import and the older folder-scan confirm route.
 */
import { isAbsolute, relative, sep } from 'node:path';
import { createGroup, listGroups } from '@/server/db/library-groups';

export type ImportStructure = 'flat' | 'mirror';

/** Find a group by name under a parent, or create it (tolerating a concurrent create). */
export async function findOrCreateGroup(name: string, parentId: number | null): Promise<number> {
  const find = async () =>
    (await listGroups()).find((g) => g.name === name && g.parentId === parentId);
  const existing = await find();
  if (existing) return existing.id;
  try {
    return (await createGroup(name, parentId)).id;
  } catch (err) {
    // createGroup throws on a sibling-name conflict: another import beat us to
    // it. Re-find; anything else is a real error.
    const raced = await find();
    if (raced) return raced.id;
    throw err;
  }
}

/** Group for a new series whose files live in `seriesDir`. */
export async function resolveImportGroup(opts: {
  targetGroupId: number | null;
  structure: ImportStructure | null | undefined;
  scanRoot: string | null | undefined;
  seriesDir: string;
}): Promise<number | null> {
  const target = opts.targetGroupId ?? null;
  if (opts.structure !== 'mirror' || !opts.scanRoot) return target;
  const rel = relative(opts.scanRoot, opts.seriesDir);
  // Never materialize '..' segments as groups.
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return target;
  const segments = rel.split(sep).filter(Boolean);
  segments.pop(); // the series folder itself is the series, not a group
  let parentId: number | null = target;
  for (const name of segments) {
    parentId = await findOrCreateGroup(name, parentId);
  }
  return parentId;
}
