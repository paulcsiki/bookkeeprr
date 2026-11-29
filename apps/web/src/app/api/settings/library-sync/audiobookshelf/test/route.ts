import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import {
  audiobookshelfSetting,
  hasAudiobookshelfConnection,
} from '@/server/db/settings/audiobookshelf';
import { scanLibrary, AudiobookshelfError } from '@/server/library-sync/audiobookshelf';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const cfg = await audiobookshelfSetting.get();
  // Testing works while turned off: off only means imports do not use it.
  if (!hasAudiobookshelfConnection(cfg)) {
    return NextResponse.json({ error: 'not configured' }, { status: 503 });
  }
  try {
    await scanLibrary({ baseUrl: cfg.baseUrl!, apiToken: cfg.apiToken! }, cfg.libraryId!);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof AudiobookshelfError ? err.message : (err as Error).message;
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
