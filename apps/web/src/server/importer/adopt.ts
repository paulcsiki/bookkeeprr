/**
 * adopt.ts — create a series from a matched Candidate and adopt existing
 * on-disk files as library_files (in-place, no moving/renaming).
 *
 * Used by the import-grid confirm step.
 */

import { stat } from 'node:fs/promises';
import { dirname, sep } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';
import { getSeries, insertSeries, updateSeries } from '@/server/db/series';
import { insertVolume, listVolumesBySeries } from '@/server/db/volumes';
import {
  insertLibraryFile,
  getLibraryFileByPath,
  listLibraryFilesBySeries,
} from '@/server/db/library-files';
import { getAllNamingTemplates } from '@/server/db/settings/naming';
import { adoptedFoldersSetting } from '@/server/db/settings/library';
import { deriveCurrentSeriesDir } from './series-dir';
import { enqueueJob } from '@/server/db/jobs';
import {
  contentTypeSubdir,
  getAllLibraryRoots,
  getLibraryDir,
  getMediaRoot,
} from '@/server/content-type/paths';
import { ebookHydrateDescriptor } from '@/server/jobs/kinds/ebook-hydrate';
import { audiobookHydrateDescriptor } from '@/server/jobs/kinds/audiobook-hydrate';
import { bookSeriesDetectDescriptor } from '@/server/jobs/kinds/book-series-detect';
import { googleBooksHydrateDescriptor } from '@/server/jobs/kinds/googlebooks-hydrate';
import { metadataHydrateDescriptor } from '@/server/jobs/kinds/metadata-hydrate';
import { comicvineHydrateDescriptor } from '@/server/jobs/kinds/comicvine-hydrate';
import { sanitizeForFs, kickHydrate, enqueueReleaseSearchOnAdd } from './series-helpers';
import type { ScanItem } from './import-scan';
import type { Candidate } from './match-candidate';
import { fileVolume, isPerFileVolumeItem, type ExistingSeriesMatch } from './owned-check';
import type { ContentType } from '@/server/content-type';
import { syncAfterLibraryChange } from '@/server/library-sync';
import { resolveImportGroup, type ImportStructure } from './import-group';

// ---------------------------------------------------------------------------
// Exported types
// ---------------------------------------------------------------------------

export type AdoptRow = {
  item: ScanItem;
  /** Metadata candidate (new/resolved series). Null when `existingSeries` drives adoption. */
  match: Candidate | null;
  /** Set to adopt into a series already in the library at the parsed volume. */
  existingSeries?: ExistingSeriesMatch | null;
  monitor: boolean;
  qualityProfileId: number;
  /** Library group for a series this row creates (ignored for existing series). */
  groupId?: number | null;
  /**
   * `mirror` files a series this row creates into nested groups that mirror
   * its folders below `scanRoot` (under `groupId`); `flat` (default) uses
   * `groupId` as is.
   */
  structure?: ImportStructure | null;
  /** Folder the scan started from; defaults to the content type's library folder. */
  scanRoot?: string | null;
};

// ---------------------------------------------------------------------------
// Core: create a series from a matched Candidate
// ---------------------------------------------------------------------------

/**
 * Insert a new series row for the given Candidate + content type, enqueue the
 * appropriate hydrate jobs, and return the new series id.
 *
 * For ebook: mirrors the route's ebook branch (insertSeries + enqueue
 * ebook_hydrate / book_series_detect + optional release-search).
 * For audiobook: mirrors the route's audiobook branch.
 * Other content types are not supported by this path (use the route directly).
 */
export async function createSeriesFromMatch(
  m: Candidate,
  contentType: ContentType,
  opts: {
    qualityProfileId: number;
    monitoring: 'all' | 'none';
    /** Route-only extras — the import flow leaves these undefined. */
    description?: string | null;
    /** Defaults to 1 when undefined (import flow always creates a single volume). */
    totalVolumes?: number | null;
    groupId?: number | null;
    asin?: string | null;
    narrator?: string | null;
    runtimeMinutes?: number | null;
  },
): Promise<number> {
  if (contentType === 'ebook') {
    const authorSafe = sanitizeForFs(m.author ?? 'Unknown');
    const titleSafe = sanitizeForFs(m.title);
    const root = await getMediaRoot();
    const baseRoot = `${root}/${contentTypeSubdir('ebook')}/${authorSafe}/${titleSafe}`;
    const id = await insertSeries({
      contentType: 'ebook',
      openlibraryId: m.source === 'openlibrary' ? m.sourceId : null,
      isbn: m.isbn ?? null,
      author: m.author ?? null,
      titleEnglish: m.title,
      status: 'finished',
      rootPath: baseRoot,
      qualityProfileId: opts.qualityProfileId,
      coverUrl: m.coverUrl ?? null,
      description: opts.description ?? null,
      totalVolumes: opts.totalVolumes ?? 1,
      granularity: 'volume',
      monitoring: opts.monitoring,
      groupId: opts.groupId ?? null,
    });
    // googlebooks id lives in a separate column — set it after insert since
    // SeriesCreate doesn't expose it (it's a SeriesUpdate field only).
    if (m.source === 'googlebooks') {
      await updateSeries(id, { googleBooksVolumeId: m.sourceId });
    }
    await enqueueReleaseSearchOnAdd(id, opts.monitoring);
    await enqueueJob('ebook_hydrate', { seriesId: id });
    await enqueueJob('book_series_detect', { seriesId: id });
    kickHydrate(ebookHydrateDescriptor, bookSeriesDetectDescriptor);
    return id;
  }

  if (contentType === 'light_novel') {
    const authorSafe = sanitizeForFs(m.author ?? 'Unknown');
    const titleSafe = sanitizeForFs(m.title);
    const root = await getMediaRoot();
    const baseRoot = `${root}/${contentTypeSubdir('light_novel')}/${authorSafe}/${titleSafe}`;
    const id = await insertSeries({
      contentType: 'light_novel',
      openlibraryId: m.source === 'openlibrary' ? m.sourceId : null,
      isbn: m.isbn ?? null,
      author: m.author ?? null,
      titleEnglish: m.title,
      status: 'finished',
      rootPath: baseRoot,
      qualityProfileId: opts.qualityProfileId,
      coverUrl: m.coverUrl ?? null,
      description: opts.description ?? null,
      totalVolumes: opts.totalVolumes ?? 1,
      granularity: 'volume',
      monitoring: opts.monitoring,
      groupId: opts.groupId ?? null,
    });
    if (m.source === 'googlebooks') {
      await updateSeries(id, { googleBooksVolumeId: m.sourceId });
    }
    await enqueueReleaseSearchOnAdd(id, opts.monitoring);
    await enqueueJob('googlebooks_hydrate', { seriesId: id });
    await enqueueJob('book_series_detect', { seriesId: id });
    kickHydrate(googleBooksHydrateDescriptor, bookSeriesDetectDescriptor);
    return id;
  }

  if (contentType === 'audiobook') {
    const authorSafe = sanitizeForFs(m.author ?? 'Unknown');
    const titleSafe = sanitizeForFs(m.title);
    const root = await getMediaRoot();
    const baseRoot = `${root}/${contentTypeSubdir('audiobook')}/${authorSafe}/${titleSafe}`;
    const id = await insertSeries({
      contentType: 'audiobook',
      asin: opts.asin ?? null,
      author: m.author ?? null,
      narrator: opts.narrator ?? null,
      titleEnglish: m.title,
      status: 'finished',
      rootPath: baseRoot,
      qualityProfileId: opts.qualityProfileId,
      coverUrl: m.coverUrl ?? null,
      description: opts.description ?? null,
      totalVolumes: opts.totalVolumes ?? 1,
      runtimeMinutes: opts.runtimeMinutes ?? null,
      granularity: 'volume',
      monitoring: opts.monitoring,
      groupId: opts.groupId ?? null,
    });
    await enqueueJob('audiobook_hydrate', { seriesId: id });
    await enqueueJob('book_series_detect', { seriesId: id });
    kickHydrate(audiobookHydrateDescriptor, bookSeriesDetectDescriptor);
    return id;
  }

  if (contentType === 'manga' || contentType === 'comic') {
    const titleSafe = sanitizeForFs(m.title);
    const root = await getMediaRoot();
    const anilistId = m.source === 'anilist' ? Number(m.sourceId) : null;
    const comicvineId = m.source === 'comicvine' ? Number(m.sourceId) : null;
    if (anilistId === null && comicvineId === null) {
      throw new Error(`a ${contentType} needs an AniList or ComicVine match`);
    }
    const id = await insertSeries({
      contentType,
      anilistId,
      comicvineId,
      // ComicVine candidates carry the publisher in `author`.
      publisher: m.source === 'comicvine' ? m.author : null,
      startYear: m.year,
      titleEnglish: m.title,
      status: m.status ?? 'releasing',
      rootPath: `${root}/${contentTypeSubdir(contentType)}/${titleSafe}`,
      qualityProfileId: opts.qualityProfileId,
      coverUrl: m.coverUrl ?? null,
      // Comics are issue-based; imported manga files are volumes.
      granularity: contentType === 'comic' ? 'chapter' : 'volume',
      monitoring: opts.monitoring,
      groupId: opts.groupId ?? null,
    });
    if (comicvineId !== null) {
      await enqueueJob('comicvine_hydrate', { seriesId: id });
      kickHydrate(comicvineHydrateDescriptor);
    } else {
      await enqueueJob('metadata_hydrate', { seriesId: id });
      kickHydrate(metadataHydrateDescriptor);
    }
    await enqueueReleaseSearchOnAdd(id, opts.monitoring);
    return id;
  }

  throw new Error(`createSeriesFromMatch: unsupported contentType "${contentType}"`);
}

// ---------------------------------------------------------------------------
// Find existing series by provider id or title+contentType
// ---------------------------------------------------------------------------

async function findExistingSeries(m: Candidate, contentType: ContentType): Promise<number | null> {
  const db = getDb();

  // 1. By provider id (strongest signal)
  if (m.source === 'anilist' || m.source === 'comicvine') {
    const col = m.source === 'anilist' ? series.anilistId : series.comicvineId;
    const rows = await db
      .select({ id: series.id })
      .from(series)
      .where(and(eq(col, Number(m.sourceId)), eq(series.contentType, contentType)))
      .limit(1);
    if (rows[0]) return rows[0].id;
  } else if (m.source === 'openlibrary') {
    const rows = await db
      .select({ id: series.id })
      .from(series)
      .where(eq(series.openlibraryId, m.sourceId))
      .limit(1);
    if (rows[0]) return rows[0].id;
  } else if (m.source === 'googlebooks') {
    const rows = await db
      .select({ id: series.id })
      .from(series)
      .where(eq(series.googleBooksVolumeId, m.sourceId))
      .limit(1);
    if (rows[0]) return rows[0].id;
  }

  // 2. Fallback: titleEnglish + contentType
  const rows = await db
    .select({ id: series.id })
    .from(series)
    .where(and(eq(series.titleEnglish, m.title), eq(series.contentType, contentType)))
    .limit(1);
  return rows[0]?.id ?? null;
}

/**
 * Group for a series an adopt row creates. A folder item's folder is the
 * series folder; a single-file item's series folder is the file's folder.
 */
async function groupForNewSeries(row: AdoptRow): Promise<number | null> {
  const target = row.groupId ?? null;
  if (row.structure !== 'mirror') return target;
  const singleFile = row.item.files.length === 1 && row.item.files[0] === row.item.path;
  return resolveImportGroup({
    targetGroupId: target,
    structure: 'mirror',
    scanRoot: row.scanRoot ?? (await getLibraryDir(row.item.contentType)),
    seriesDir: singleFile ? dirname(row.item.path) : row.item.path,
  });
}

/**
 * Adoption tracks files in place, but the series row may carry a conventional
 * `<root>/<Author>/<Title>` path from creation that doesn't exist on disk.
 * Re-derive the series dir from the tracked files (same logic as the rename
 * engine) and persist it so rootPath reflects where the files actually live.
 */
async function reconcileRootPath(seriesId: number): Promise<void> {
  const s = await getSeries(seriesId);
  if (!s) return;
  const files = await listLibraryFilesBySeries(seriesId);
  if (files.length === 0) return;
  const templates = await getAllNamingTemplates(s.contentType);
  const hasVolumeSubfolder = templates.volume_subfolder.trim().length > 0;
  const roots = await knownRoots();
  // Files adopted from outside every library root say nothing about where the
  // series folder is: derive it from the files inside the library when there
  // are any, so one outside file cannot drag the common folder up to "/".
  const paths = files.map((f) => f.path);
  const inside = paths.filter((p) => isUnderAny(p, roots));
  const derived = deriveCurrentSeriesDir(
    inside.length > 0 ? inside : paths,
    hasVolumeSubfolder,
    s.rootPath,
  );
  // A derived folder that is "/" or contains a whole library root is never a
  // series folder; keep what the series has.
  if (derived === '/' || roots.some((r) => r === derived || r.startsWith(derived + sep))) return;
  if (derived !== s.rootPath) await updateSeries(seriesId, { rootPath: derived });
}

async function knownRoots(): Promise<string[]> {
  return [await getMediaRoot(), ...(await getAllLibraryRoots())].map((r) =>
    r.length > 1 ? r.replace(/\/+$/, '') : r,
  );
}

function isUnderAny(path: string, roots: string[]): boolean {
  return roots.some((r) => path === r || path.startsWith(r + sep));
}

/** Remember the folder an outside-the-library item was adopted from, so the reader may serve it. */
async function rememberAdoptedFolder(item: ScanItem): Promise<void> {
  const roots = await knownRoots();
  const folder =
    item.files.length === 1 && item.files[0] === item.path ? dirname(item.path) : item.path;
  if (folder === '/' || isUnderAny(folder, roots)) return;
  const known = await adoptedFoldersSetting.get();
  if (!known.includes(folder)) await adoptedFoldersSetting.set([...known, folder]);
}

// ---------------------------------------------------------------------------
// Batch adopt
// ---------------------------------------------------------------------------

/**
 * For each AdoptRow:
 *   1. Find (or create) the series via provider id / title+contentType.
 *   2. Ensure volume 1 exists.
 *   3. For each file: skip if already tracked; else insertLibraryFile.
 *   4. Reconcile monitoring (updateSeries if it differs from row.monitor).
 *
 * Fully idempotent — re-running the same rows adopts nothing new.
 *
 * Rows whose contentType is unsupported (manga/comic) or that throw for any
 * reason are skipped rather than aborting the batch. They appear in `skipped`.
 *
 * Returns:
 *   imported  — number of new library_file rows created across all rows.
 *   seriesIds — deduplicated list of series ids touched.
 *   skipped   — rows that were not adopted, with a reason per row.
 */
export async function adoptImportRows(rows: AdoptRow[]): Promise<{
  imported: number;
  seriesIds: number[];
  skipped: { path: string; reason: string }[];
}> {
  let imported = 0;
  const seriesIdSet = new Set<number>();
  const skipped: { path: string; reason: string }[] = [];

  for (const row of rows) {
    try {
      const monitoring: 'all' | 'none' = row.monitor ? 'all' : 'none';

      // ── 1. Resolve (or create) the series + target volume number ─────────
      // Two adoption modes:
      //  • existingSeries → adopt into that library series at the PARSED volume.
      //    (A new volume of an already-present series, e.g. Solo Leveling v08.)
      //  • match          → resolve/create a series from the metadata candidate
      //    (single-book flow, volume 1).
      let seriesId: number;
      let volumeNumber: number;
      if (row.existingSeries) {
        seriesId = row.existingSeries.seriesId;
        volumeNumber = row.existingSeries.volume;
      } else if (row.match) {
        seriesId =
          (await findExistingSeries(row.match, row.item.contentType)) ??
          (await createSeriesFromMatch(row.match, row.item.contentType, {
            qualityProfileId: row.qualityProfileId,
            monitoring,
            groupId: await groupForNewSeries(row),
          }));
        volumeNumber = 1;
      } else {
        throw new Error('adopt row has neither a match nor an existingSeries');
      }
      seriesIdSet.add(seriesId);

      // ── 2. Volume per file ───────────────────────────────────────────────
      // A manga/comic folder adopted into an existing series links each file
      // to the volume parsed from its own name (falling back to the item
      // volume); everything else (single books, audiobook tracks) shares one.
      // Manga and comic files carry their own volume number (a folder holds a
      // whole series; a loose file names its volume); fall back to the item's.
      const perFile =
        isPerFileVolumeItem(row.item) ||
        row.item.contentType === 'manga' ||
        row.item.contentType === 'comic';
      const vols = await listVolumesBySeries(seriesId);
      const volumeIds = new Map(vols.map((v) => [v.number, v.id]));
      const volumeIdFor = async (n: number): Promise<number> => {
        const known = volumeIds.get(n);
        if (known !== undefined) return known;
        const id = await insertVolume({ seriesId, number: n });
        volumeIds.set(n, id);
        return id;
      };

      // ── 3. Adopt each file (idempotent) ──────────────────────────────────
      for (const filePath of row.item.files) {
        const existing = await getLibraryFileByPath(filePath);
        if (existing) continue; // already tracked
        const n = perFile ? (fileVolume(filePath) ?? volumeNumber) : volumeNumber;
        const volumeId = await volumeIdFor(n);
        // Each file records its own size; the item total only stands in for a
        // single-file item whose file cannot be read.
        let sizeBytes = row.item.files.length === 1 ? row.item.sizeBytes : 0;
        try {
          sizeBytes = (await stat(filePath)).size;
        } catch {
          // keep the fallback
        }
        await insertLibraryFile({
          seriesId,
          volumeId,
          path: filePath,
          sizeBytes,
          sourceReleaseId: null,
        });
        imported++;
      }

      // ── 4. Reconcile monitoring ───────────────────────────────────────────
      // Only for the match/create path. Adopting a new volume INTO an existing
      // series must not silently flip that series' monitoring (the user may have
      // set it deliberately); leave `existingSeries` adoptions untouched.
      // Intentionally normalizes any monitoring value (incl. 'future'/'missing') to the grid's binary all/none.
      if (!row.existingSeries) {
        const seriesRow = await getDb()
          .select({ monitoring: series.monitoring })
          .from(series)
          .where(eq(series.id, seriesId))
          .limit(1);
        const currentMonitoring = seriesRow[0]?.monitoring;
        const targetMonitoring: 'all' | 'none' = row.monitor ? 'all' : 'none';
        if (currentMonitoring !== targetMonitoring) {
          await updateSeries(seriesId, { monitoring: targetMonitoring });
        }
      }

      await rememberAdoptedFolder(row.item);

      // ── 5. Reconcile rootPath with where the files actually live ─────────
      await reconcileRootPath(seriesId);
    } catch (err) {
      skipped.push({
        path: row.item.path,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (imported > 0) await syncAfterLibraryChange(Array.from(seriesIdSet));
  return { imported, seriesIds: Array.from(seriesIdSet), skipped };
}
