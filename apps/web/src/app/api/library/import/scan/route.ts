import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { NextResponse } from 'next/server';
import { ImportScanBody } from '@/server/openapi/schemas/library-import';
import { requireAdmin } from '@/server/auth/require-admin';
import { scanLibraryRootsForImport } from '@/server/importer/import-scan';
import { matchScanItem, type MatchedItem } from '@/server/importer/match-candidate';
import {
  loadExistingSeriesWithOwnedVolumes,
  isScanItemAlreadyOwned,
  matchExistingSeries,
  withoutOwnedFiles,
} from '@/server/importer/owned-check';

export const dynamic = 'force-dynamic';

/**
 * Maximum number of items to match concurrently. Each item fans out to up to
 * two metadata providers (OpenLibrary + Google Books), so keeping this capped
 * avoids hammering the provider APIs when the library is large.
 */
const CONCURRENCY_CAP = 8;

/**
 * POST /api/library/import/scan — admin-only.
 *
 * Scans all configured library roots for untracked files, then queries metadata
 * providers (OpenLibrary, Google Books) for each found item in parallel (capped
 * at CONCURRENCY_CAP). Returns the full matched-item list so the import grid
 * can present suggestions for each file.
 *
 * Path-dedup (against library_files.path) happens inside scanLibraryRootsForImport.
 * Volume-dedup (skip items whose volume is already owned by a matching series)
 * happens here, after the scan, before metadata provider fan-out.
 *
 * 401/403 use the `{ message }` envelope.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  // Optional body: `{ path }` scans that folder instead of the library folders.
  const raw = await req.text();
  let root: string | undefined;
  if (raw.trim().length > 0) {
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: 'bad json' }, { status: 400 });
    }
    const parsed = ImportScanBody.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });
    root = parsed.data.path;
    if (root !== undefined) {
      if (!isAbsolute(root)) {
        return NextResponse.json({ error: 'path must be absolute' }, { status: 400 });
      }
      const st = await stat(root).catch(() => null);
      if (!st?.isDirectory()) {
        return NextResponse.json({ error: 'path is not a readable folder' }, { status: 400 });
      }
    }
  }

  const [scanItems, existing] = await Promise.all([
    scanLibraryRootsForImport(root === undefined ? {} : { root }),
    loadExistingSeriesWithOwnedVolumes(),
  ]);

  // Per-volume ownership filter: exclude items whose volume is already in the
  // library under a title-matching series. Missing volumes of an existing series
  // and items for brand-new series still surface.
  // Manga/comic folder items are decided per file: owned volumes are dropped
  // from the folder and the rest (e.g. new volumes) still surface.
  const unownedItems = scanItems
    .filter((item) => !isScanItemAlreadyOwned(item, existing))
    .map((item) => withoutOwnedFiles(item, existing));

  // Split: items that belong to a series already in the library are matched
  // locally (no external provider call) and offered as "add to <series>". The
  // rest fall through to the OpenLibrary/Google Books matcher.
  const items: MatchedItem[] = [];
  const needsProvider: typeof unownedItems = [];
  for (const item of unownedItems) {
    const localMatch = matchExistingSeries(item, existing);
    if (localMatch) {
      items.push({
        ...item,
        contentType: localMatch.contentType,
        best: null,
        alternatives: [],
        existingSeries: localMatch,
      });
    } else {
      needsProvider.push(item);
    }
  }

  for (let i = 0; i < needsProvider.length; i += CONCURRENCY_CAP) {
    const batch = needsProvider.slice(i, i + CONCURRENCY_CAP);
    const results = await Promise.all(batch.map((item) => matchScanItem(item)));
    items.push(...results);
  }

  return NextResponse.json({ items });
}
