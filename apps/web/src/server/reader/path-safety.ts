import { realpathSync } from 'node:fs';
import path from 'node:path';
import { getLibraryFile } from '@/server/db/library-files';
import { getSeries } from '@/server/db/series';
import { getAllLibraryRoots, getMediaRoot } from '@/server/content-type/paths';
import { adoptedFoldersSetting } from '@/server/db/settings/library';
import type { LibraryFileRow } from '@/server/db/schema';

export type ResolvedFile =
  { ok: true; path: string; row: LibraryFileRow } | { ok: false; error: 'not_found' | 'forbidden' };

/**
 * Resolve a library file to a safe absolute path on disk.
 *
 * Guards against path traversal / symlink escape: the file's real path must
 * be the media root or an effective per-type library root (each resolved
 * through symlinks), or live underneath one, or sit inside the folder of the
 * series that tracks them (files adopted in place). A missing DB row or a path that
 * does not exist on disk yields 'not_found'; a path that resolves outside
 * every root yields 'forbidden'.
 */
export async function resolveLibraryFilePath(fileId: number): Promise<ResolvedFile> {
  const row = await getLibraryFile(fileId);
  if (row === null) return { ok: false, error: 'not_found' };

  let realPath: string;
  try {
    realPath = realpathSync(row.path);
  } catch {
    // File does not exist on disk (or is otherwise unreadable).
    return { ok: false, error: 'not_found' };
  }

  const roots: string[] = [];
  for (const root of [await getMediaRoot(), ...(await getAllLibraryRoots())]) {
    // A missing/unresolvable root holds nothing.
    try {
      roots.push(realpathSync(root));
    } catch {
      // skip
    }
  }

  // Files adopted in place from a folder outside every library root stay
  // readable through their own series folder: the file must sit lexically
  // under it and still resolve inside it (a symlink out of it is refused).
  const own = await getSeries(row.seriesId);
  if (own !== null && own.rootPath !== null && own.rootPath !== '') {
    const lexical = path.resolve(own.rootPath);
    if (path.resolve(row.path).startsWith(lexical + path.sep)) {
      try {
        roots.push(realpathSync(lexical));
      } catch {
        // missing series folder: nothing extra to allow
      }
    }
  }

  // Folders files were adopted from in place (outside every library root).
  for (const folder of await adoptedFoldersSetting.get()) {
    if (folder === '' || folder === path.sep) continue;
    const lexical = path.resolve(folder);
    if (path.resolve(row.path).startsWith(lexical + path.sep)) {
      try {
        roots.push(realpathSync(lexical));
      } catch {
        // folder gone
      }
    }
  }

  const isUnderRoot = roots.some((r) => realPath === r || realPath.startsWith(r + path.sep));
  if (!isUnderRoot) return { ok: false, error: 'forbidden' };

  return { ok: true, path: realPath, row };
}
