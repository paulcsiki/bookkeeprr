import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import {
  scanMatches,
  libraryFiles,
  volumes,
  chapters,
  type ScanMatchRow,
} from '@/server/db/schema';
import { dirHash } from '@/lib/dir-hash';
import { getSeriesByAniListId, insertSeries } from '@/server/db/series';
import { resolveImportGroup } from '@/server/importer/import-group';
import { seedDefaultQualityProfile } from '@/server/db/quality-profiles';
import { enqueueJob } from '@/server/db/jobs';
import { logger } from '@/server/logger';
import { syncAfterLibraryChange } from '@/server/library-sync';
import { withWriteLock } from '@/server/db/write-lock';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';
import type { ScanProposal } from '@/server/scanner/match';
import type { ContentType } from '@/server/content-type';

export const dynamic = 'force-dynamic';

type AniListStash = {
  anilistId?: number;
  titleRomaji?: string | null;
  titleEnglish?: string | null;
  titleNative?: string | null;
  coverUrl?: string | null;
  status?: 'releasing' | 'finished' | 'hiatus' | 'cancelled';
} | null;

// The library scan stashes a content-type-tagged `proposal`. Pre-upgrade manga
// scans only stashed `aniListMatch`; keep reading it for back-compat.
type Stash = { proposal?: ScanProposal | null; aniListMatch?: AniListStash };

function parseStash(json: string): Stash {
  try {
    return JSON.parse(json) as Stash;
  } catch {
    return {};
  }
}

/** Normalize either stash form (new proposal, or legacy aniListMatch) to one proposal. */
function stashProposal(stash: Stash): ScanProposal | null {
  if (stash.proposal && stash.proposal.contentType) return stash.proposal;
  const m = stash.aniListMatch;
  if (m && typeof m.anilistId === 'number') {
    return {
      contentType: 'manga',
      granularity: 'volume',
      anilistId: m.anilistId,
      titleEnglish: m.titleEnglish ?? null,
      titleRomaji: m.titleRomaji ?? null,
      titleNative: m.titleNative ?? null,
      coverUrl: m.coverUrl ?? null,
      status: m.status ?? undefined,
    };
  }
  return null;
}

type RouteContext = { params: Promise<{ dirHash: string }> };

/**
 * Confirm-time group assignment for NEWLY created series (pre-existing matched
 * series keep their group, never moved by an import): the scan session's
 * target group and flat/mirror structure, see `resolveImportGroup`.
 */
function groupForRow(row: ScanMatchRow): Promise<number | null> {
  return resolveImportGroup({
    targetGroupId: row.targetGroupId ?? null,
    structure: row.structure === 'mirror' ? 'mirror' : 'flat',
    scanRoot: row.scanRootPath,
    seriesDir: dirname(row.filePath),
  });
}

export async function POST(req: Request, ctx: RouteContext): Promise<NextResponse> {
  // "Import from disk" is admin-only, like /api/library/import*.
  const auth = await requireAdmin(req);
  if ('status' in auth)
    return NextResponse.json({ message: auth.message }, { status: auth.status });

  const { dirHash: targetHash } = await ctx.params;

  const allPending = (await getDb()
    .select()
    .from(scanMatches)
    .where(eq(scanMatches.status, 'pending'))) as ScanMatchRow[];
  const pendingInGroup = allPending.filter((r) => dirHash(dirname(r.filePath)) === targetHash);
  if (pendingInGroup.length === 0) {
    return NextResponse.json({ error: 'group not found or already resolved' }, { status: 404 });
  }

  // Files already in the library are dropped from the group: re-adding them
  // would only create an empty duplicate series. When some are tracked, their
  // series is the natural owner of the rest of the folder.
  const trackedRows = await getDb()
    .select({ path: libraryFiles.path, seriesId: libraryFiles.seriesId })
    .from(libraryFiles)
    .where(
      inArray(
        libraryFiles.path,
        pendingInGroup.map((r) => r.filePath),
      ),
    );
  const trackedPaths = new Set(trackedRows.map((r) => r.path));
  const trackedOwner = trackedRows[0]?.seriesId ?? null;
  if (trackedPaths.size > 0) {
    await getDb()
      .update(scanMatches)
      .set({ status: 'confirmed', reviewedAt: new Date(), proposedSeriesId: trackedOwner })
      .where(
        and(eq(scanMatches.status, 'pending'), inArray(scanMatches.filePath, [...trackedPaths])),
      );
  }
  const groupRows = pendingInGroup.filter((r) => !trackedPaths.has(r.filePath));
  if (groupRows.length === 0) {
    // Nothing new to add: resolve the group against the series that owns the
    // files, never a fresh (empty) one.
    return NextResponse.json(
      { seriesId: trackedOwner, importedCount: 0, skippedCount: trackedPaths.size },
      { status: 200 },
    );
  }

  let proposedSeriesId: number | null = null;
  let proposal: ScanProposal | null = null;

  for (const r of groupRows) {
    if (r.proposedSeriesId !== null && proposedSeriesId === null)
      proposedSeriesId = r.proposedSeriesId;
    if (proposal === null) proposal = stashProposal(parseStash(r.parserDebugJson));
  }

  if (proposedSeriesId === null) proposedSeriesId = trackedOwner;

  if (proposedSeriesId === null && proposal === null) {
    return NextResponse.json({ error: 'match required before confirm' }, { status: 400 });
  }

  const directory = dirname(groupRows[0]!.filePath);
  const hasChapter = groupRows.some((r) => r.proposedChapter !== null);
  // Comics are issue/chapter-based; otherwise honour the proposal's granularity,
  // falling back to "chapter if any file parsed as a chapter, else volume".
  const granularity: 'volume' | 'chapter' =
    proposal?.contentType === 'comic'
      ? 'chapter'
      : (proposal?.granularity ?? (hasChapter ? 'chapter' : 'volume'));

  let seriesId: number;
  let createdNewSeries = false;
  let createdContentType: ContentType = proposal?.contentType ?? 'manga';
  if (proposedSeriesId !== null) {
    seriesId = proposedSeriesId;
  } else {
    const p = proposal!;
    const existing = p.anilistId != null ? await getSeriesByAniListId(p.anilistId) : null;
    if (existing) {
      seriesId = existing.id;
    } else {
      const qpId = await seedDefaultQualityProfile();
      const groupId = await groupForRow(groupRows[0]!);
      seriesId = await insertSeries({
        groupId,
        contentType: p.contentType,
        anilistId: p.anilistId ?? null,
        openlibraryId: p.openlibraryId ?? null,
        isbn: p.isbn ?? null,
        asin: p.asin ?? null,
        author: p.author ?? null,
        startYear: p.startYear ?? null,
        status: p.status ?? 'releasing',
        rootPath: directory,
        qualityProfileId: qpId,
        titleEnglish: p.titleEnglish ?? null,
        titleRomaji: p.titleRomaji ?? null,
        titleNative: p.titleNative ?? null,
        coverUrl: p.coverUrl ?? null,
        totalVolumes: p.totalVolumes ?? null,
        monitoring: 'none',
        granularity,
      });
      createdNewSeries = true;
      createdContentType = p.contentType;
    }
  }

  // Pre-compute file sizes outside the transaction (fs.stat is async)
  const sizesByPath = new Map<string, number>();
  for (const r of groupRows) {
    try {
      const st = await fs.stat(r.filePath);
      sizesByPath.set(r.filePath, st.size);
    } catch (err) {
      logger().warn(
        { filePath: r.filePath, err },
        'confirm: fs.stat failed, falling back to sizeBytes=0',
      );
      sizesByPath.set(r.filePath, 0);
    }
  }

  let importedCount = 0;
  let skippedCount = trackedPaths.size;

  await withWriteLock(() =>
    getDb().transaction((tx) => {
      for (const r of groupRows) {
        let volumeId: number | null = null;
        let chapterId: number | null = null;
        if (r.proposedVolume !== null) {
          const v = tx
            .select()
            .from(volumes)
            .where(and(eq(volumes.seriesId, seriesId), eq(volumes.number, r.proposedVolume)))
            .limit(1)
            .all();
          if (v[0]) {
            volumeId = v[0].id;
          } else {
            // No volume row yet — the series was just created here, or metadata
            // hydration hasn't populated volumes. Create it (as the release
            // importer does) so the file LINKS to a volume. Without this every
            // volume reads "missing" even though the file imported fine.
            const ins = tx
              .insert(volumes)
              .values({ seriesId, number: r.proposedVolume })
              .returning({ id: volumes.id })
              .all();
            volumeId = ins[0]?.id ?? null;
          }
        } else if (r.proposedChapter !== null && /^\d+(?:\.\d+)?$/.test(r.proposedChapter)) {
          const ns = parseFloat(r.proposedChapter);
          const c = tx
            .select()
            .from(chapters)
            .where(and(eq(chapters.seriesId, seriesId), eq(chapters.numberSort, ns)))
            .limit(1)
            .all();
          chapterId = c[0]?.id ?? null;
        }

        const sizeBytes = sizesByPath.get(r.filePath) ?? 0;

        try {
          tx.insert(libraryFiles)
            .values({
              seriesId,
              volumeId,
              chapterId,
              path: r.filePath,
              sizeBytes,
              sourceReleaseId: null,
            })
            .run();
          importedCount++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/UNIQUE constraint failed/i.test(msg)) {
            skippedCount++;
          } else {
            throw err;
          }
        }

        tx.update(scanMatches)
          .set({ status: 'confirmed', reviewedAt: new Date(), proposedSeriesId: seriesId })
          .where(eq(scanMatches.id, r.id))
          .run();
      }
    }),
  );

  if (importedCount > 0) await syncAfterLibraryChange([seriesId]);

  if (createdNewSeries && importedCount > 0) {
    // Hydrate from the source matching the content type — previously this always
    // ran the manga pipeline, leaving ebook/audiobook/comic metadata empty.
    if (createdContentType === 'manga') {
      await enqueueJob('metadata_hydrate', { seriesId });
      await enqueueJob('mangadex_chapter_sync', { seriesId });
    } else if (createdContentType === 'light_novel') {
      await enqueueJob('metadata_hydrate', { seriesId });
    } else if (createdContentType === 'comic') {
      await enqueueJob('comicvine_hydrate', { seriesId });
    } else if (createdContentType === 'ebook') {
      await enqueueJob('ebook_hydrate', { seriesId });
    } else if (createdContentType === 'audiobook') {
      await enqueueJob('audiobook_hydrate', { seriesId });
    }
  }

  const actor = await auditActor(req);
  await recordAuditEvent({
    actor,
    action: 'scan.group_confirm',
    target: { kind: 'scan_group', id: targetHash },
    metadata: { seriesId, importedCount, skippedCount },
    context: auditContext(req),
  });

  return NextResponse.json({ seriesId, importedCount, skippedCount }, { status: 200 });
}
