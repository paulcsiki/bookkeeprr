/**
 * Where a file lands in the library, and putting it there.
 *
 * The importer and volume bundling share this: the naming templates render the
 * series folder (+ optional volume subfolder) and the file name, and
 * `resolveDestination` picks a free path (suffixing on a clash, skipping a
 * byte-identical file).
 */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { getDb } from '@/server/db/client';
import { withWriteLock } from '@/server/db/write-lock';
import { libraryFiles, type SeriesRow, type VolumeRow } from '@/server/db/schema';
import { groupPath } from '@/server/db/library-groups';
import { getAllNamingTemplates } from '@/server/db/settings/naming';
import { getLibraryDir } from '@/server/content-type/paths';
import { render, type NamingContext } from '@/server/naming/engine';
import {
  hardlinkOrCopy,
  needsHash,
  resolveDestination,
  sha1OfFile,
  type Comparison,
  type ResolvedDestination,
} from './fs-ops';

export type NamingTemplates = Awaited<ReturnType<typeof getAllNamingTemplates>>;

/** The release fields naming reads; null when no release is involved (bundling). */
export type NamingRelease = { groupName: string | null; language: string | null } | null;

export function buildNamingContext(
  series: SeriesRow,
  seriesGroupPath: string[],
  release: NamingRelease,
  target: NamingContext['target'],
  sourceExt: string,
): NamingContext {
  return {
    series: {
      english: series.titleEnglish,
      romaji: series.titleRomaji,
      native: series.titleNative,
      anilistId: series.anilistId,
      year: series.startYear ?? null,
      publisher: series.publisher ?? null,
      author: series.author ?? null,
      groupPath: seriesGroupPath,
    },
    release: {
      group: release?.groupName ?? null,
      language: (release?.language as 'en' | 'jp' | null | undefined) ?? null,
    },
    target,
    source: { ext: sourceExt },
  };
}

/** The series' group path segments (empty when ungrouped). */
export async function seriesGroupPathOf(series: SeriesRow): Promise<string[]> {
  return series.groupId != null ? groupPath(series.groupId) : [];
}

/**
 * Directory a file of this series is placed in: series folder + optional
 * volume subfolder, rendered for the file's target (so `{volume}` in the
 * subfolder template resolves).
 */
export async function seriesTargetDir(
  series: SeriesRow,
  seriesGroupPath: string[],
  templates: NamingTemplates,
  release: NamingRelease,
  target: NamingContext['target'] = {},
): Promise<string> {
  const libraryDir = await getLibraryDir(series.contentType);
  const folderCtx = buildNamingContext(series, seriesGroupPath, release, {}, '');
  const seriesDir = join(libraryDir, render(templates.series_folder, folderCtx));
  const volumeSubfolderTemplate = templates.volume_subfolder.trim();
  if (!volumeSubfolderTemplate) return seriesDir;
  const ctx = buildNamingContext(series, seriesGroupPath, release, target, '');
  return join(seriesDir, render(volumeSubfolderTemplate, ctx));
}

/**
 * Put `sourcePath` at `<targetDir>/<filename>` (or a suffixed sibling) by
 * hardlink, falling back to copy. A byte-identical file already at a candidate
 * path yields `skip-identical` (nothing written) unless `allowIdentical` is
 * false, in which case it is treated as a clash and the next suffix is tried.
 */
export async function placeFileAt(opts: {
  targetDir: string;
  filename: string;
  sourcePath: string;
  sizeBytes: number;
  allowIdentical?: boolean;
}): Promise<ResolvedDestination> {
  const { targetDir, filename, sourcePath, sizeBytes } = opts;
  const allowIdentical = opts.allowIdentical ?? true;
  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }
  const desiredPath = join(targetDir, filename);

  // Idempotency compare: hash both files regardless of size threshold
  const compare = async (existingPath: string): Promise<Comparison> => {
    if (!existsSync(existingPath)) return 'none';
    if (!allowIdentical) return 'different';
    try {
      const dstStat = statSync(existingPath);
      if (dstStat.size !== sizeBytes) return 'different';
      // Per spec §6.4: always hash for idempotency check
      const srcHash = await sha1OfFile(sourcePath);
      const dstHash = await sha1OfFile(existingPath);
      return srcHash === dstHash ? 'identical' : 'different';
    } catch {
      return 'different';
    }
  };

  // The destination is claimed by an exclusive create. When a concurrent
  // writer claims the chosen name first (EEXIST), resolve again: the name is
  // now taken, so the next free suffix is picked. The returned path is always
  // one this call created (or a byte-identical existing file it skipped).
  for (let attempt = 0; ; attempt++) {
    const resolved = await resolveDestination(desiredPath, compare);
    if (resolved.action === 'skip-identical') return resolved;
    try {
      await hardlinkOrCopy(sourcePath, resolved.path);
      return resolved;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || attempt >= 5) throw err;
    }
  }
}

/** Synchronous drizzle transaction handle (better-sqlite3). */
export type SyncTx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

/**
 * Place a volume CBZ the way the importer places a volume file (the `volume`
 * naming template, no release) and insert its `library_files` row with
 * `volume_id` set.
 *
 * `opts.inTransaction` runs inside the same write lock + transaction as the
 * row insert, so callers can make dependent DB changes atomic with it (it must
 * use the given `tx` synchronously and must not take the write lock). When the
 * transaction fails, the placed file is removed and the error rethrown.
 */
export async function placeVolumeFile(
  series: SeriesRow,
  volume: Pick<VolumeRow, 'id' | 'number'>,
  sourceCbzPath: string,
  opts: { inTransaction?: (tx: SyncTx, libraryFileId: number, path: string) => void } = {},
): Promise<{ libraryFileId: number; path: string }> {
  const templates = await getAllNamingTemplates(series.contentType);
  const seriesGroupPath = await seriesGroupPathOf(series);
  const targetDir = await seriesTargetDir(series, seriesGroupPath, templates, null, {
    volume: volume.number,
  });
  const rawExt = extname(sourceCbzPath);
  const ext = (rawExt ? rawExt.replace(/^\./, '') : 'cbz').toLowerCase();
  const ctx = buildNamingContext(series, seriesGroupPath, null, { volume: volume.number }, ext);
  const filename = render(templates.volume, ctx);
  const sizeBytes = statSync(sourceCbzPath).size;

  const placed = await placeFileAt({
    targetDir,
    filename,
    sourcePath: sourceCbzPath,
    sizeBytes,
    allowIdentical: false,
  });
  const path = placed.path;
  try {
    const hash = needsHash(sizeBytes) ? await sha1OfFile(path) : null;
    const libraryFileId = await withWriteLock(() =>
      getDb().transaction((tx) => {
        const row = tx
          .insert(libraryFiles)
          .values({
            seriesId: series.id,
            volumeId: volume.id,
            chapterId: null,
            path,
            sizeBytes,
            hashSha1: hash,
            sourceReleaseId: null,
          })
          .returning({ id: libraryFiles.id })
          .get();
        if (!row) throw new Error('library_files insert returned no row');
        opts.inTransaction?.(tx, row.id, path);
        return row.id;
      }),
    );
    return { libraryFileId, path };
  } catch (err) {
    // `path` was created exclusively by this call (allowIdentical: false never
    // skips), so removing it can never touch another writer's file.
    await unlink(path).catch(() => {});
    throw err;
  }
}
