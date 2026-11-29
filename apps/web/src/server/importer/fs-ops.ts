import { constants, copyFileSync, createReadStream, linkSync, statSync } from 'node:fs';
import { copyFile, rename, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, basename, extname, join } from 'node:path';

const HASH_THRESHOLD_BYTES = 50 * 1024 * 1024;
const MAX_SUFFIX = 50;

export function needsHash(sizeBytes: number): boolean {
  return sizeBytes > HASH_THRESHOLD_BYTES;
}

export function sameFilesystem(a: string, b: string): boolean {
  try {
    return statSync(a).dev === statSync(b).dev;
  } catch {
    return false;
  }
}

/**
 * Hardlink `src` to `dst`, or copy it across filesystems. Both create `dst`
 * exclusively: an existing `dst` (e.g. claimed by a concurrent writer) is never
 * overwritten; the call fails with EEXIST instead.
 */
export async function hardlinkOrCopy(src: string, dst: string): Promise<void> {
  try {
    linkSync(src, dst);
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EXDEV') {
      copyFileSync(src, dst, constants.COPYFILE_EXCL);
      return;
    }
    throw err;
  }
}

/**
 * Move `src` to `dst`: a rename, or copy + unlink when they sit on different
 * filesystems (EXDEV). The copy never overwrites an existing `dst`.
 */
export async function moveFile(src: string, dst: string): Promise<void> {
  try {
    await rename(src, dst);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await copyFile(src, dst, constants.COPYFILE_EXCL);
    await unlink(src);
  }
}

export async function sha1OfFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha1');
    const s = createReadStream(path);
    s.on('data', (chunk) => h.update(chunk));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

export type Comparison = 'identical' | 'different' | 'none';

export type ResolvedDestination = {
  path: string;
  action: 'write' | 'skip-identical' | 'suffixed';
};

function withSuffix(originalPath: string, n: number): string {
  if (n === 0) return originalPath;
  const dir = dirname(originalPath);
  const ext = extname(originalPath);
  const stem = basename(originalPath, ext);
  return join(dir, `${stem} (${n})${ext}`);
}

export async function resolveDestination(
  desiredPath: string,
  compare: (existingPath: string) => Promise<Comparison>,
): Promise<ResolvedDestination> {
  for (let n = 0; n <= MAX_SUFFIX; n++) {
    const candidate = withSuffix(desiredPath, n);
    const c = await compare(candidate);
    if (c === 'none') {
      return { path: candidate, action: n === 0 ? 'write' : 'suffixed' };
    }
    if (c === 'identical') {
      return { path: candidate, action: 'skip-identical' };
    }
    // 'different' → try next suffix
  }
  throw new Error(`exhausted-suffix: ${desiredPath}`);
}
