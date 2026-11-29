import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import type { PayloadFile } from '@/server/download-clients/types';
import { sevenZipBin } from '@/server/reader/formats/archive';

const execFileP = promisify(execFile);

const OUTER_ARCHIVE_RE = /\.(zip|rar|7z)$/i;

/** Files the importer can place (comic archives, ebooks, audio). */
const IMPORTABLE_RE = /\.(cbz|cbr|zip|rar|7z|epub|mobi|pdf|azw3?|m4b|m4a|mp3|aac|flac|ogg)$/i;

export function isOuterArchive(name: string): boolean {
  return OUTER_ARCHIVE_RE.test(name);
}

/**
 * A file extracted from an outer archive. `name` is its path inside the
 * archive (used for parsing); `absPath` is where it sits on disk.
 */
export type ExtractedFile = PayloadFile & { absPath: string };

export type Unpacked = { tempDir: string; files: ExtractedFile[] };

/**
 * Extract `absolutePath` into a fresh temp dir. Returns null when extraction
 * fails (the temp dir is removed). The caller owns `tempDir` on success and
 * must remove it once the files are placed.
 */
export async function unpackArchive(absolutePath: string): Promise<Unpacked | null> {
  let tempDir: string;
  try {
    tempDir = await mkdtemp(join(tmpdir(), 'bookkeeprr-unpack-'));
  } catch {
    return null;
  }
  try {
    await execFileP(sevenZipBin(), ['x', '-y', `-o${tempDir}`, absolutePath], {
      timeout: 60_000,
    });
    const entries = await readdir(tempDir, { recursive: true, withFileTypes: true });
    const files: ExtractedFile[] = [];
    for (const e of entries) {
      if (!e.isFile()) continue;
      const full = join(e.parentPath ?? tempDir, e.name);
      const s = await stat(full);
      files.push({ name: relative(tempDir, full), size: s.size, absPath: full });
    }
    return { tempDir, files };
  } catch {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    return null;
  }
}

/**
 * True when an unpacked outer archive holds something the importer can place.
 * An archive of bare images (a `.zip`/`.rar`/`.7z` comic) is not an outer pack:
 * it is itself the comic archive.
 */
export function holdsImportableFiles(files: PayloadFile[]): boolean {
  return files.some((f) => IMPORTABLE_RE.test(f.name));
}
