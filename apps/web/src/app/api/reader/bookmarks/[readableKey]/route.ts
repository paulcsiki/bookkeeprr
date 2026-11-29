import { type NextRequest, NextResponse } from 'next/server';
import { CreateReaderBookmarkSchema, parseReadableKey } from '@bookkeeprr/types';
import { requireUserId } from '@/server/auth/require-user';
import { createBookmark, listBookmarks, toReaderBookmark } from '@/server/db/reader-bookmarks';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ readableKey: string }> };

/** Validate the readableKey path param; null when malformed. */
function resolveKey(key: string): string | null {
  try {
    parseReadableKey(key);
    return key;
  } catch {
    return null;
  }
}

/** List the caller's bookmarks for a readable, in reading order. */
export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const userId = await requireUserId(req);
  if (userId === null) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const key = resolveKey((await ctx.params).readableKey);
  if (key === null) return NextResponse.json({ error: 'invalid readableKey' }, { status: 400 });

  const rows = await listBookmarks(userId, key);
  return NextResponse.json({ bookmarks: rows.map(toReaderBookmark) }, { status: 200 });
}

/** Save a new bookmark at a position in a readable. */
export async function POST(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const userId = await requireUserId(req);
  if (userId === null) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const key = resolveKey((await ctx.params).readableKey);
  if (key === null) return NextResponse.json({ error: 'invalid readableKey' }, { status: 400 });

  let body;
  try {
    body = CreateReaderBookmarkSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: 'invalid payload', detail: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }

  const row = await createBookmark({
    userId,
    readableKey: key,
    position: body.position,
    locator: body.locator ?? null,
    label: body.label,
    excerpt: body.excerpt ?? null,
    note: body.note ?? null,
    deviceName: body.deviceName ?? null,
  });
  return NextResponse.json(toReaderBookmark(row), { status: 201 });
}
