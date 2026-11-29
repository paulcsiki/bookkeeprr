import { type NextRequest, NextResponse } from 'next/server';
import { requireUserId } from '@/server/auth/require-user';
import { getSeries } from '@/server/db/series';
import { listVolumesBySeries } from '@/server/db/volumes';
import { listChaptersBySeries } from '@/server/db/chapters';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import { listActiveDownloadsForSeries } from '@/server/db/downloads';
import { listReadChapterIds } from '@/server/db/chapter-read';
import {
  buildChapterItems,
  downloadingNumbers,
  looseChapterFiles,
  toActiveDownload,
} from '@/app/(app)/library/[id]/view-model';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/series/[id]/chapters - the series' chapters for the current user.
 *
 * Session- or Bearer-gated. Each chapter carries whether it is on disk (its
 * own file, its volume's file, or covered by `ownedThroughChapter`), whether an
 * active download covers it, whether it is a loose chapter file not yet inside
 * a volume file, the user's read flag and the library file to open.
 */
export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const userId = await requireUserId(req);
  if (userId === null) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const n = Number((await ctx.params).id);
  if (!Number.isInteger(n) || n <= 0) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }
  const series = await getSeries(n);
  if (!series) return NextResponse.json({ error: 'not found' }, { status: 404 });

  const [volumes, chapters, files, downloads, readIds] = await Promise.all([
    listVolumesBySeries(n),
    listChaptersBySeries(n),
    listLibraryFilesBySeries(n),
    listActiveDownloadsForSeries(n, ['queued', 'downloading', 'completed', 'importing']),
    listReadChapterIds(userId, n),
  ]);

  const downloading = downloadingNumbers(downloads.map(toActiveDownload), 'chapter');
  const items = buildChapterItems({
    chapters,
    volumes,
    files,
    ownedThroughChapter: series.ownedThroughChapter,
    downloading,
  });
  // Every file the chapter owns itself (not the volume file that holds it),
  // oldest first, so a chapter can be re-routed like a volume.
  const filesByChapter = new Map<
    number,
    { id: number; format: string | null; sizeBytes: number }[]
  >();
  for (const f of [...files].sort((a, b) => a.id - b.id)) {
    if (f.chapterId === null) continue;
    const list = filesByChapter.get(f.chapterId) ?? [];
    list.push({
      id: f.id,
      format: /\.([a-z0-9]{2,5})$/i.exec(f.path)?.[1]?.toUpperCase() ?? null,
      sizeBytes: f.sizeBytes ?? 0,
    });
    filesByChapter.set(f.chapterId, list);
  }
  const loose = new Set(looseChapterFiles(files, chapters).map((l) => l.chapter.id));

  return NextResponse.json({
    chapters: items.map((c) => ({
      id: c.id,
      number: c.numberText,
      numberSort: c.numberSort,
      title: c.title,
      released: c.released,
      volumeNumber: c.volumeNumber,
      present: c.present,
      downloading: c.downloading,
      loose: loose.has(c.id),
      read: readIds.has(c.id),
      // The file to open: the chapter's own file, else the volume file that
      // actually holds it (a bundle that doesn't list it doesn't count).
      fileId: c.file?.id ?? c.volumeFileId,
      libraryFiles: filesByChapter.get(c.id) ?? [],
    })),
  });
}
