/**
 * Volume bundling: turn a complete set of Suwayomi chapter downloads of a
 * volume-granularity series into one volume CBZ.
 *
 * Only chapter files bookkeeprr itself imported from Suwayomi are ever
 * repacked or deleted. Files the user placed or scanned, and chapter files
 * imported from torrents, are never touched (a volume needing any of them is
 * not bundled).
 *
 * Per volume:
 * - no volume file, >= 1 mapped chapter, every mapped chapter has a chapter
 *   file: extract each chapter CBZ in chapter order, rename pages so they sort
 *   chapter-then-page, pack one CBZ, place it like an imported volume file, move
 *   reading progress, then delete the chapter files.
 * - a volume file exists and chapter files of that volume exist: the chapter
 *   files are redundant and are deleted.
 * - otherwise (no mapped chapters, or any mapped chapter missing): nothing.
 *
 * Safety: the volume file and its row are committed (in one write-locked
 * transaction with the chapter-row deletes and progress moves) BEFORE any
 * chapter file leaves disk. Any failure before that commit leaves the chapter
 * files and rows untouched. Staging is always removed.
 */
import { execFile } from 'node:child_process';
import { syncAfterLibraryChange } from '@/server/library-sync';
import { lstat, mkdir, mkdtemp, readdir, rename, rm, stat, unlink } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { and, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { buildReadableKey } from '@bookkeeprr/types';
import { getDb } from '@/server/db/client';
import { withWriteLock } from '@/server/db/write-lock';
import {
  chapterRead,
  chapters,
  downloads,
  indexers,
  libraryFiles,
  readingProgress,
  releases,
  type LibraryFileRow,
  type SeriesRow,
  type VolumeRow,
} from '@/server/db/schema';
import { getSeries } from '@/server/db/series';
import { listVolumesBySeries } from '@/server/db/volumes';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import { downloadsRoot } from '@/server/download-clients/paths';
import { placeVolumeFile, type SyncTx } from '@/server/importer/place';
import { IMAGE_RE, sevenZipBin } from '@/server/reader/formats/archive';
import { pageToPosition, positionToPage } from '@/components/reader/lib/position';
import { recordAuditEvent } from '@/server/audit/record';
import { logger } from '@/server/logger';

const execFileAsync = promisify(execFile);

const CHAPTER_ARCHIVE_RE = /\.(cbz|zip)$/i;

export type BundleResult = { bundled: number[]; cleanedUp: number[] };

type MappedChapter = { id: number; numberSort: number };

/** Root of the per-volume staging dirs. */
export function bundleStagingRoot(): string {
  return join(downloadsRoot(), 'bundle-staging');
}

const pad4 = (n: number): string => String(n).padStart(4, '0');

/** Regular image files under `dir`, natural-sorted by their path relative to `dir`. */
async function listPageFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    if (!IMAGE_RE.test(e.name)) continue;
    const full = join(e.parentPath, e.name);
    // Only plain files: an archive entry extracted as a symlink is never packed.
    const st = await lstat(full);
    if (!st.isFile()) continue;
    out.push(full);
  }
  return out.sort((a, b) =>
    relative(dir, a).localeCompare(relative(dir, b), undefined, { numeric: true }),
  );
}

/** True for an entry path that is absolute or climbs out of the extraction dir. */
export function isUnsafeEntryPath(name: string): boolean {
  if (name.startsWith('/') || name.startsWith('\\') || /^[A-Za-z]:/.test(name)) return true;
  return name.split(/[\\/]/).some((seg) => seg === '..');
}

/**
 * Entry paths of an archive via `7z l -slt` (execFile, no shell). The header
 * block before the `----------` separator describes the archive itself and is
 * skipped.
 */
async function listArchiveEntries(bin: string, archive: string): Promise<string[]> {
  const { stdout } = await execFileAsync(bin, ['l', '-slt', archive], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = stdout.split(/\r?\n/);
  const sep = lines.findIndex((l) => l.trim() === '----------');
  const names: string[] = [];
  for (const line of sep >= 0 ? lines.slice(sep + 1) : []) {
    const m = /^Path = (.*)$/.exec(line);
    if (m) names.push(m[1]!);
  }
  return names;
}

type StagedPages = {
  /** Page file names in volume order. */
  names: string[];
  /** Per chapter (in `ordered` order): its first page index and page count. */
  chapters: { start: number; count: number }[];
};

/** Extract every chapter in order into `pagesDir` as `c<idx>_p<page>.<ext>`. */
async function stagePages(
  staging: string,
  pagesDir: string,
  ordered: { chapter: MappedChapter; file: LibraryFileRow }[],
): Promise<StagedPages> {
  const bin = sevenZipBin();
  const names: string[] = [];
  const spans: StagedPages['chapters'] = [];
  for (let i = 0; i < ordered.length; i++) {
    const { chapter, file } = ordered[i]!;
    const exDir = join(staging, `x${pad4(i + 1)}`);
    await mkdir(exDir, { recursive: true });
    try {
      // Refuse archives whose entries would land outside the extraction dir.
      const unsafe = (await listArchiveEntries(bin, file.path)).find(isUnsafeEntryPath);
      if (unsafe !== undefined) throw new Error(`unsafe entry path ${JSON.stringify(unsafe)}`);
      await execFileAsync(bin, ['x', '-y', `-o${exDir}`, file.path], {
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (err) {
      throw new Error(
        `chapter ${chapter.numberSort}: extract failed: ${(err as Error).message.split('\n')[0]}`,
        { cause: err },
      );
    }
    const pages = await listPageFiles(exDir);
    if (pages.length === 0) throw new Error(`chapter ${chapter.numberSort}: no pages`);
    spans.push({ start: names.length, count: pages.length });
    for (let p = 0; p < pages.length; p++) {
      const ext = extname(pages[p]!).replace(/^\./, '').toLowerCase();
      const name = `c${pad4(i + 1)}_p${pad4(p + 1)}.${ext}`;
      await rename(pages[p]!, join(pagesDir, name));
      names.push(name);
    }
    await rm(exDir, { recursive: true, force: true });
  }
  return { names, chapters: spans };
}

/** Readable keys of the given library files (the reader's page-file key). */
function pageKeys(fileIds: number[]): string[] {
  return fileIds.map((id) => buildReadableKey({ kind: 'page', fileId: id }));
}

type FileProgress = {
  userId: number;
  readableKey: string;
  libraryFileId: number | null;
  position: number;
  finished: boolean;
};

/** Delete reading-progress rows for the given files; returns the deleted rows. */
function deleteFileProgress(tx: SyncTx, fileIds: number[]): FileProgress[] {
  const where = or(
    inArray(readingProgress.readableKey, pageKeys(fileIds)),
    inArray(readingProgress.libraryFileId, fileIds),
  );
  const rows = tx
    .select({
      userId: readingProgress.userId,
      readableKey: readingProgress.readableKey,
      libraryFileId: readingProgress.libraryFileId,
      position: readingProgress.position,
      finished: readingProgress.finished,
    })
    .from(readingProgress)
    .where(where)
    .all();
  tx.delete(readingProgress).where(where).run();
  return rows;
}

/**
 * Where a user's reading lands in the bundled volume: finished when every
 * chapter is read (a chapter_read row or finished progress on its file);
 * otherwise the first page of the first unread chapter, refined by any
 * progress inside that chapter's file. Null when there is nothing to carry
 * (the result would be the volume's first page, unfinished).
 */
export function carriedVolumeProgress(input: {
  /** Per chapter in volume order: read state and in-file progress (0..1) or null. */
  chapters: { read: boolean; position: number | null; start: number; count: number }[];
  totalPages: number;
}): { finished: true } | { finished: false; page: number; position: number } | null {
  const firstUnread = input.chapters.findIndex((c) => !c.read);
  if (firstUnread === -1) return { finished: true };
  const c = input.chapters[firstUnread]!;
  const within = c.position != null && c.position > 0 ? positionToPage(c.position, c.count) : 0;
  const page = c.start + within;
  if (page <= 0) return null;
  return { finished: false, page, position: pageToPosition(page, input.totalPages) };
}

/** Throw unless every one of `fileIds` still has its library_files row. */
function assertRowsPresent(tx: SyncTx, fileIds: number[]): void {
  const n = tx
    .select({ id: libraryFiles.id })
    .from(libraryFiles)
    .where(inArray(libraryFiles.id, fileIds))
    .all().length;
  if (n !== fileIds.length) throw new Error('chapter files changed during bundling');
}

/**
 * Remove files from disk after their rows are gone. Best-effort: logs failures
 * and returns the paths that could not be deleted (still on disk, no row).
 */
async function unlinkAll(paths: string[], log: ReturnType<typeof logger>): Promise<string[]> {
  const failed: string[] = [];
  for (const p of paths) {
    try {
      await unlink(p);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      log.warn({ err: (err as Error).message, path: p }, 'could not delete chapter file');
      failed.push(p);
    }
  }
  return failed;
}

/** True when `path` is a regular, non-empty file on disk. */
async function isUsableFile(path: string): Promise<boolean> {
  try {
    const st = await stat(path);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

/** Chapter ids a bundled volume file holds, or null for any other volume file. */
function bundledChapterIds(
  file: Pick<LibraryFileRow, 'bundledChapterIdsJson'>,
): Set<number> | null {
  if (file.bundledChapterIdsJson == null) return null;
  try {
    const v = JSON.parse(file.bundledChapterIdsJson) as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []);
  } catch {
    return new Set();
  }
}

/**
 * A volume file already exists: drop the chapter files it makes redundant.
 * Only when the volume file is on disk and non-empty, and, for a volume
 * bookkeeprr bundled itself, only chapters whose pages it actually holds (a
 * chapter mapped to the volume afterwards stays). Returns false when nothing
 * was cleaned up.
 */
async function cleanUpChapterFiles(
  volumeFiles: LibraryFileRow[],
  chapterFiles: LibraryFileRow[],
  log: ReturnType<typeof logger>,
): Promise<boolean> {
  let volFile: LibraryFileRow | undefined;
  for (const f of volumeFiles) {
    if (await isUsableFile(f.path)) {
      volFile = f;
      break;
    }
  }
  if (!volFile) {
    log.warn(
      { paths: volumeFiles.map((f) => f.path) },
      'volume file missing or empty on disk; keeping chapter files',
    );
    return false;
  }
  const held = bundledChapterIds(volFile);
  const redundant = held ? chapterFiles.filter((f) => held.has(f.chapterId!)) : chapterFiles;
  if (redundant.length === 0) return false;
  const ids = redundant.map((f) => f.id);
  await withWriteLock(() =>
    getDb().transaction((tx) => {
      const still = tx
        .select({ id: libraryFiles.id })
        .from(libraryFiles)
        .where(eq(libraryFiles.id, volFile.id))
        .get();
      if (!still) throw new Error('volume file vanished before cleanup');
      deleteFileProgress(tx, ids);
      tx.delete(libraryFiles).where(inArray(libraryFiles.id, ids)).run();
    }),
  );
  await unlinkAll(
    redundant.map((f) => f.path),
    log,
  );
  return true;
}

async function bundleVolume(
  series: SeriesRow,
  volume: VolumeRow,
  mapped: MappedChapter[],
  ordered: { chapter: MappedChapter; file: LibraryFileRow }[],
  chapterFiles: LibraryFileRow[],
  log: ReturnType<typeof logger>,
): Promise<void> {
  const root = bundleStagingRoot();
  await mkdir(root, { recursive: true });
  const staging = await mkdtemp(join(root, `${series.id}-${volume.id}-`));
  try {
    const pagesDir = join(staging, 'pages');
    await mkdir(pagesDir, { recursive: true });
    const staged = await stagePages(staging, pagesDir, ordered);
    const names = staged.names;
    const archive = join(staging, `volume-${volume.number}.cbz`);
    // execFile, no shell: page names are passed explicitly, in page order.
    await execFileAsync(sevenZipBin(), ['a', '-tzip', '-mx=0', '-y', archive, ...names], {
      cwd: pagesDir,
      maxBuffer: 16 * 1024 * 1024,
    });

    const chapterFileIds = chapterFiles.map((f) => f.id);
    const mappedIds = mapped.map((c) => c.id);
    const placed = await placeVolumeFile(series, volume, archive, {
      inTransaction: (tx, volumeFileId) => {
        // Re-check under the lock: a concurrent run (or a torrent import) may
        // have placed a volume file, or chapter files may have gone.
        const other = tx
          .select({ id: libraryFiles.id })
          .from(libraryFiles)
          .where(
            and(
              eq(libraryFiles.volumeId, volume.id),
              isNull(libraryFiles.chapterId),
              ne(libraryFiles.id, volumeFileId),
            ),
          )
          .limit(1)
          .get();
        if (other) throw new Error('a volume file appeared during bundling');
        assertRowsPresent(tx, chapterFileIds);
        // The volume's chapter mapping must be exactly the one staged: a chapter
        // mapped meanwhile (MangaDex sync) would be missing from the bundle.
        const nowMapped = tx
          .select({ id: chapters.id })
          .from(chapters)
          .where(eq(chapters.volumeId, volume.id))
          .all()
          .map((c) => c.id)
          .sort((a, b) => a - b);
        const stagedIds = [...mappedIds].sort((a, b) => a - b);
        if (
          nowMapped.length !== stagedIds.length ||
          nowMapped.some((id, i) => id !== stagedIds[i])
        ) {
          throw new Error('chapter mapping changed during bundling');
        }
        tx.update(libraryFiles)
          .set({ bundledChapterIdsJson: JSON.stringify(mappedIds) })
          .where(eq(libraryFiles.id, volumeFileId))
          .run();

        // Carry reading progress. Users who had progress on any chapter file, or
        // who marked chapters read, are considered; their chapter-file progress
        // is dropped. A user who has read every mapped chapter gets the volume
        // as finished; a partial reader lands on the first unread chapter
        // (inside it, when they had started it). chapter_read rows stay.
        const progressRows = deleteFileProgress(tx, chapterFileIds);
        const readRows = tx
          .select({ userId: chapterRead.userId, chapterId: chapterRead.chapterId })
          .from(chapterRead)
          .where(inArray(chapterRead.chapterId, mappedIds))
          .all();
        const users = new Set<number>([
          ...progressRows.map((r) => r.userId),
          ...readRows.map((r) => r.userId),
        ]);
        const readableKey = buildReadableKey({ kind: 'page', fileId: volumeFileId });
        const now = new Date();
        for (const userId of users) {
          const userRead = new Set(
            readRows.filter((r) => r.userId === userId).map((r) => r.chapterId),
          );
          const chaptersState = ordered.map((o, i) => {
            const key = buildReadableKey({ kind: 'page', fileId: o.file.id });
            const prog = progressRows.find(
              (r) =>
                r.userId === userId && (r.readableKey === key || r.libraryFileId === o.file.id),
            );
            const fileFinished = prog != null && (prog.finished || prog.position >= 0.999);
            return {
              read: userRead.has(o.chapter.id) || fileFinished,
              position: prog?.position ?? null,
              start: staged.chapters[i]!.start,
              count: staged.chapters[i]!.count,
            };
          });
          const carried = carriedVolumeProgress({
            chapters: chaptersState,
            totalPages: names.length,
          });
          if (!carried) continue;
          // Same row shape upsertProgress writes (which takes the write lock
          // itself, so it cannot be called here).
          const values = {
            userId,
            readableKey,
            seriesId: series.id,
            volumeId: volume.id,
            libraryFileId: volumeFileId,
            contentType: series.contentType,
            position: carried.finished ? 1 : carried.position,
            locatorJson: carried.finished ? 'null' : JSON.stringify({ page: carried.page }),
            finished: carried.finished,
            deviceId: null,
            deviceName: null,
          };
          tx.insert(readingProgress)
            .values({ ...values, createdAt: now, updatedAt: now })
            .onConflictDoUpdate({
              target: [readingProgress.userId, readingProgress.readableKey],
              set: { ...values, updatedAt: now },
            })
            .run();
        }

        tx.delete(libraryFiles).where(inArray(libraryFiles.id, chapterFileIds)).run();
      },
    });

    // The volume file and its row are committed; only now remove chapter files.
    const undeleted = await unlinkAll(
      chapterFiles.map((f) => f.path),
      log,
    );
    log.info(
      { seriesId: series.id, volume: volume.number, chapters: mapped.length, path: placed.path },
      'bundled chapters into volume',
    );
    await recordAuditEvent({
      actor: { kind: 'system' },
      action: 'library.volume_bundled',
      target: { kind: 'volume', id: String(volume.id) },
      metadata: {
        seriesId: series.id,
        volumeNumber: volume.number,
        chapterCount: mapped.length,
        libraryFileId: placed.libraryFileId,
        path: placed.path,
        undeletedChapterFiles: undeleted,
      },
    });
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Library files of the series that bookkeeprr imported from a Suwayomi
 * download: the source release is on the Suwayomi indexer, or was fetched by
 * the Suwayomi download client. Files with no source release (user-placed or
 * scanned) never qualify.
 */
async function suwayomiImportedFileIds(seriesId: number): Promise<Set<number>> {
  const db = getDb();
  const viaIndexer = await db
    .select({ id: libraryFiles.id })
    .from(libraryFiles)
    .innerJoin(releases, eq(libraryFiles.sourceReleaseId, releases.id))
    .innerJoin(indexers, eq(releases.indexerId, indexers.id))
    .where(
      and(
        eq(libraryFiles.seriesId, seriesId),
        isNotNull(libraryFiles.chapterId),
        eq(indexers.kind, 'suwayomi'),
      ),
    );
  const viaClient = await db
    .select({ id: libraryFiles.id })
    .from(libraryFiles)
    .innerJoin(downloads, eq(downloads.releaseId, libraryFiles.sourceReleaseId))
    .where(
      and(
        eq(libraryFiles.seriesId, seriesId),
        isNotNull(libraryFiles.chapterId),
        eq(downloads.client, 'suwayomi'),
      ),
    );
  return new Set([...viaIndexer, ...viaClient].map((r) => r.id));
}

/**
 * Bundle every complete volume of a volume-granularity series and clean up
 * chapter files made redundant by an existing volume file. Returns the volume
 * numbers bundled and cleaned up. A failure on one volume is logged and leaves
 * that volume's chapter files untouched; the next volume still runs.
 */
export async function bundleCompleteVolumes(seriesId: number): Promise<BundleResult> {
  // One run per series at a time in this process: a second run waits for the
  // first, then sees its result (a volume file) instead of racing it.
  const prev = inFlight.get(seriesId) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(() => bundleSeries(seriesId));
  const tail = run.catch(() => {});
  inFlight.set(seriesId, tail);
  try {
    return await run;
  } finally {
    if (inFlight.get(seriesId) === tail) inFlight.delete(seriesId);
  }
}

const inFlight = new Map<number, Promise<unknown>>();

async function bundleSeries(seriesId: number): Promise<BundleResult> {
  const log = logger().child({ component: 'volume_bundle', seriesId });
  const result: BundleResult = { bundled: [], cleanedUp: [] };
  const series = await getSeries(seriesId);
  if (!series || series.granularity !== 'volume') return result;

  const vols = (await listVolumesBySeries(seriesId)).sort((a, b) => a.number - b.number);
  const chapterRows = await getDb()
    .select({ id: chapters.id, volumeId: chapters.volumeId, numberSort: chapters.numberSort })
    .from(chapters)
    .where(eq(chapters.seriesId, seriesId));
  const files = await listLibraryFilesBySeries(seriesId);
  const fromSuwayomi = await suwayomiImportedFileIds(seriesId);

  for (const volume of vols) {
    const mapped = chapterRows
      .filter((c) => c.volumeId === volume.id)
      .sort((a, b) => a.numberSort - b.numberSort);
    if (mapped.length === 0) continue;
    const mappedIds = new Set(mapped.map((c) => c.id));
    const allChapterFiles = files.filter((f) => f.chapterId != null && mappedIds.has(f.chapterId));
    // Only files bookkeeprr imported from Suwayomi are ever repacked or deleted.
    const chapterFiles = allChapterFiles.filter((f) => fromSuwayomi.has(f.id));
    if (chapterFiles.length === 0) continue;
    const volumeFiles = files.filter((f) => f.volumeId === volume.id && f.chapterId == null);

    try {
      if (volumeFiles.length > 0) {
        if (await cleanUpChapterFiles(volumeFiles, chapterFiles, log)) {
          result.cleanedUp.push(volume.number);
        }
        continue;
      }
      // Any other chapter file (user-placed, scanned or torrent) in this volume
      // would be left loose next to the bundle: leave the whole volume alone.
      if (allChapterFiles.length !== chapterFiles.length) continue;

      // One file per mapped chapter (lowest id wins when a chapter has several).
      const ordered: { chapter: MappedChapter; file: LibraryFileRow }[] = [];
      for (const chapter of mapped) {
        const file = chapterFiles
          .filter((f) => f.chapterId === chapter.id)
          .sort((a, b) => a.id - b.id)[0];
        if (!file) break;
        ordered.push({ chapter, file });
      }
      if (ordered.length !== mapped.length) continue; // partially downloaded
      if (!ordered.every((o) => CHAPTER_ARCHIVE_RE.test(o.file.path))) {
        log.info({ volume: volume.number }, 'chapter files are not CBZ; not bundling');
        continue;
      }

      await bundleVolume(series, volume, mapped, ordered, chapterFiles, log);
      result.bundled.push(volume.number);
    } catch (err) {
      log.warn(
        { err: (err as Error).message, volume: volume.number },
        'volume bundling failed; chapter files left in place',
      );
    }
  }
  if (result.bundled.length > 0) await syncAfterLibraryChange([seriesId]);
  return result;
}
