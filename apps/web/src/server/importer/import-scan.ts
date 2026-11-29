import { readdir, stat, lstat } from 'node:fs/promises';
import { join, basename, dirname, relative, sep } from 'node:path';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';
import { getLibraryDir } from '@/server/content-type/paths';
import { listAllLibraryFilePaths } from '@/server/db/library-files';
import { contentTypeForFiles, isMediaFileFor, MEDIA_EXT_RE } from '@/server/scanner/formats';
import { parseFilename } from '@/server/parser/filename';

/** Content types imported one item per file (each file is its own book). */
const PER_FILE: ReadonlySet<ContentType> = new Set(['ebook', 'light_novel']);

function cleanTitle(name: string, opts?: { isFile?: boolean }): string {
  // Only files carry an extension — stripping "the last dot onwards" from a
  // directory name eats real content ("H.P. Lovecraft - The Complete Omnibus"
  // would collapse to "H.P").
  const base = opts?.isFile ? name.replace(/\.[^.]+$/, '') : name;
  return (
    base
      .replace(/[._]+/g, ' ')
      // Trailing volume suffix ("Foo Saga - v02"). Whitespace before the dash is
      // required so a dash INSIDE a token — the codec tag "[EC-3]", a year range
      // "1917-1926" — never truncates the name mid-way.
      .replace(/\s+-\s*v?\d+.*$/i, '')
      // Trailing bare volume marker on a loose file ("Loose Comic v01").
      .replace(/\s+v\d+(?:\.\d+)?$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export type ScanItem = {
  path: string;
  detectedTitle: string;
  contentType: ContentType;
  files: string[];
  sizeBytes: number;
};

export type ImportScanOptions = {
  /**
   * Scan this folder instead of the library folders. Its content type is
   * detected per folder from the file extensions (archives: manga, documents:
   * ebook, audio: audiobook); the import grid lets the user change it.
   */
  root?: string;
};

// Audiobook disc folders ("CD1", "Disc 2", "Part 03") belong to their book.
const DISC_DIR_RE = /^(?:cd|disc|disk|part)\s*\d+$/i;

/** A folder named like a volume ("Vol 01", "Volume 3", "v02") inside a series folder. */
function isVolumeDirName(name: string): boolean {
  if (/^(?:vol(?:ume)?\.?\s*\d+|v\d+)\b/i.test(name)) return true;
  const parsed = parseFilename(name);
  return (
    parsed.volume !== null &&
    cleanTitle(name)
      .replace(/\bv(?:ol(?:ume)?)?\.?\s*\d+.*$/i, '')
      .trim() === ''
  );
}

/** Every directory under `root` (inclusive) with the media files directly in it. */
async function filesByDir(
  root: string,
  accept: (name: string) => boolean,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const stack = [root];
  while (stack.length) {
    const d = stack.pop()!;
    let entries: string[];
    try {
      entries = await readdir(d);
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.startsWith('.') || e === '@eaDir') continue;
      const p = join(d, e);
      // lstat (not stat) so we never follow symlinks — a circular symlink in the
      // library tree would otherwise re-enqueue an ancestor dir forever.
      const st = await lstat(p).catch(() => null);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) stack.push(p);
      else if (accept(e)) {
        const list = out.get(d) ?? [];
        list.push(p);
        out.set(d, list);
      }
    }
  }
  for (const list of out.values()) list.sort();
  return out;
}

/**
 * The folder a media folder's files belong to as one item: audiobook disc
 * folders and manga/comic volume folders roll up into their parent (never
 * above the root).
 */
function itemDirFor(dir: string, root: string, contentType: ContentType): string {
  let cur = dir;
  while (cur !== root && dirname(cur) !== cur) {
    const name = basename(cur);
    const rollUp =
      contentType === 'audiobook'
        ? DISC_DIR_RE.test(name)
        : (contentType === 'manga' || contentType === 'comic') && isVolumeDirName(name);
    if (!rollUp) break;
    cur = dirname(cur);
  }
  return cur;
}

/**
 * Title for a folder item. Books and audiobooks commonly sit in
 * `Author/Title`: when the folder is nested below the root, its parent is the
 * author and the title reads "Author - Title" (the matcher splits that).
 */
function folderTitle(dir: string, root: string, contentType: ContentType): string {
  const name = cleanTitle(basename(dir));
  if (contentType !== 'audiobook') return name;
  const rel = relative(root, dir).split(sep).filter(Boolean);
  if (rel.length < 2) return name;
  return `${cleanTitle(rel[rel.length - 2]!)} - ${name}`;
}

async function sizeOf(files: string[]): Promise<number> {
  let size = 0;
  for (const f of files) size += (await stat(f).catch(() => ({ size: 0 }))).size;
  return size;
}

/**
 * Build scan items for one root.
 *
 * - ebook / light novel: one item per file, wherever it sits.
 * - manga / comic / audiobook: one item per folder that holds media files
 *   (volume and disc subfolders roll up into their series/book folder), so
 *   `Author/Title` and `Publisher/Series` layouts give one item per title;
 *   loose files directly in the root are one item each, except in a folder the
 *   user chose to scan that is itself one book (audiobook tracks) or one series
 *   (volumes sharing a title): that folder is one item.
 *
 * `fixedType` is the root's content type; null detects it per folder.
 */
/**
 * True when the files loose in a user-chosen scan folder are one book or
 * series: audiobook tracks (several files, none a single-file m4b/m4a) or
 * comic/manga volumes that all share one title. Such a folder is one item.
 */
function looseFilesAreOneItem(ct: ContentType, files: string[]): boolean {
  if (files.length < 2) return false;
  if (ct === 'audiobook') return !files.some((f) => /\.(?:m4b|m4a)$/i.test(f));
  if (ct === 'manga' || ct === 'comic') {
    const titles = new Set(
      files.map((f) => cleanTitle(basename(f), { isFile: true }).toLowerCase()),
    );
    return titles.size === 1;
  }
  return false;
}

async function scanRoot(
  root: string,
  fixedType: ContentType | null,
  tracked: Set<string>,
  chosenRoot = false,
): Promise<ScanItem[]> {
  const accept = (name: string): boolean =>
    fixedType ? isMediaFileFor(fixedType, name) : MEDIA_EXT_RE.test(name);
  const byDir = await filesByDir(root, accept);

  const perFile: ScanItem[] = [];
  const folders = new Map<string, { contentType: ContentType; files: string[] }>();

  for (const [dir, allFiles] of byDir) {
    const files = allFiles.filter((f) => !tracked.has(f));
    if (files.length === 0) continue;
    const ct = fixedType ?? contentTypeForFiles(files.map((f) => basename(f)));
    if (ct === null) continue;
    const rootIsItem = chosenRoot && dir === root && looseFilesAreOneItem(ct, files);
    if (PER_FILE.has(ct) || (dir === root && !rootIsItem)) {
      for (const f of files) {
        perFile.push({
          path: f,
          detectedTitle: cleanTitle(basename(f), { isFile: true }),
          contentType: ct,
          files: [f],
          sizeBytes: 0,
        });
      }
      continue;
    }
    const itemDir = itemDirFor(dir, root, ct);
    const entry = folders.get(itemDir) ?? { contentType: ct, files: [] };
    entry.files.push(...files);
    folders.set(itemDir, entry);
  }

  const out: ScanItem[] = [];
  for (const item of perFile) {
    item.sizeBytes = await sizeOf(item.files);
    out.push(item);
  }
  for (const [dir, { contentType, files }] of folders) {
    files.sort();
    out.push({
      path: dir,
      detectedTitle: folderTitle(dir, root, contentType),
      contentType,
      files,
      sizeBytes: await sizeOf(files),
    });
  }
  return out;
}

/**
 * Find untracked media files and group them into import items. By default
 * walks each distinct library folder once (types sharing a folder, e.g.
 * manga+comic or ebook+light novel, are walked under the first type; a local
 * series match later corrects the type). With `root`, walks that folder only.
 */
export async function scanLibraryRootsForImport(opts: ImportScanOptions = {}): Promise<ScanItem[]> {
  const tracked = new Set(await listAllLibraryFilePaths());

  if (opts.root !== undefined) {
    return scanRoot(opts.root.replace(/\/+$/, '') || '/', null, tracked, true);
  }

  const seenDir = new Set<string>();
  const targets: { ct: ContentType; root: string }[] = [];
  for (const ct of CONTENT_TYPES) {
    const root = await getLibraryDir(ct);
    if (seenDir.has(root)) continue;
    seenDir.add(root);
    targets.push({ ct, root });
  }

  const out: ScanItem[] = [];
  for (const { ct, root } of targets) {
    out.push(...(await scanRoot(root, ct, tracked)));
  }
  return out;
}
