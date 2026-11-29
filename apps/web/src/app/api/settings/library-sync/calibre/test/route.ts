import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { calibreSetting, hasCalibreConnection } from '@/server/db/settings/calibre';
import { refreshLibrary, CalibreError } from '@/server/library-sync/calibre';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const cfg = await calibreSetting.get();
  // Testing works while turned off: off only means imports do not use it.
  if (!hasCalibreConnection(cfg)) {
    return NextResponse.json({ error: 'not configured' }, { status: 503 });
  }
  try {
    await refreshLibrary(
      { baseUrl: cfg.baseUrl!, username: cfg.username, password: cfg.password },
      cfg.libraryId,
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof CalibreError ? err.message : (err as Error).message;
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
