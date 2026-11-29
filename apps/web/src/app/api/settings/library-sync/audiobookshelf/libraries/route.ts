import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { audiobookshelfSetting } from '@/server/db/settings/audiobookshelf';
import { listLibraries, AudiobookshelfError } from '@/server/library-sync/audiobookshelf';

export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<NextResponse> {
  // Calls Audiobookshelf with the stored admin token: admin-only, like the
  // other library-sync routes.
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const cfg = await audiobookshelfSetting.get();
  if (!cfg.baseUrl || !cfg.apiToken) {
    return NextResponse.json({ error: 'not configured' }, { status: 503 });
  }
  try {
    const libraries = await listLibraries({ baseUrl: cfg.baseUrl, apiToken: cfg.apiToken });
    return NextResponse.json({ libraries });
  } catch (err) {
    const message = err instanceof AudiobookshelfError ? err.message : (err as Error).message;
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
