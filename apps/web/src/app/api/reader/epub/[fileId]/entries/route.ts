import { type NextRequest, NextResponse } from 'next/server';
import { requireUserId } from '@/server/auth/require-user';
import { resolveLibraryFilePath } from '@/server/reader/path-safety';
import { listEpubEntries } from '@/server/reader/formats/epub';
import { formatForExt } from '@/server/reader/readable';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ fileId: string }> };

/**
 * List the files inside an EPUB so a client can save the book entry by entry
 * for offline reading (each entry comes from `GET /api/reader/epub/{fileId}/resource`).
 *
 * `{ entries: [{ path, size }], totalBytes }`: `size` is the uncompressed size
 * from the zip central directory, `entries` is the set of file entries the
 * resource route serves (directory entries are left out).
 *
 * Session cookie, Bearer token or API key, like the rest of the reader's file
 * routes (the short-lived `?token=` is for sub-resources only). 404 unknown
 * file, 403 a path outside the library, 415 not an EPUB or unreadable archive.
 */
export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  if ((await requireUserId(req)) === null) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { fileId } = await ctx.params;
  const r = await resolveLibraryFilePath(Number(fileId));
  if (!r.ok) {
    return NextResponse.json({ error: r.error }, { status: r.error === 'forbidden' ? 403 : 404 });
  }
  if (formatForExt(r.path) !== 'epub') {
    return NextResponse.json({ error: 'not an epub' }, { status: 415 });
  }
  try {
    return NextResponse.json(await listEpubEntries(r.path));
  } catch {
    return NextResponse.json({ error: 'not an epub' }, { status: 415 });
  }
}
