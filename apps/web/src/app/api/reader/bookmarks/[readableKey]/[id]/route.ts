import { type NextRequest, NextResponse } from 'next/server';
import { parseReadableKey } from '@bookkeeprr/types';
import { requireUserId } from '@/server/auth/require-user';
import { deleteBookmark } from '@/server/db/reader-bookmarks';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ readableKey: string; id: string }> };

/** Delete one of the caller's bookmarks. 404 when it isn't theirs or doesn't exist. */
export async function DELETE(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const userId = await requireUserId(req);
  if (userId === null) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { readableKey, id } = await ctx.params;
  try {
    parseReadableKey(readableKey);
  } catch {
    return NextResponse.json({ error: 'invalid readableKey' }, { status: 400 });
  }
  const bookmarkId = Number(id);
  if (!Number.isInteger(bookmarkId) || bookmarkId <= 0) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }

  const removed = await deleteBookmark(userId, readableKey, bookmarkId);
  if (!removed) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ ok: true }, { status: 200 });
}
