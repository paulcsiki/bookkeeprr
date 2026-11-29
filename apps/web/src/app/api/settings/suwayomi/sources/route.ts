import { NextResponse } from 'next/server';
import { suwayomiSetting, toConnection } from '@/server/db/settings/suwayomi';
import { listSources, SuwayomiError, withoutLocalSource } from '@/server/integrations/suwayomi';
import { requireAdmin } from '@/server/auth/require-admin';

export const dynamic = 'force-dynamic';

/** Installed Suwayomi sources for the preferred-sources picker (Local hidden). */
export async function GET(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  const settings = await suwayomiSetting.get();
  // Sources can be chosen while Suwayomi is turned off; only a URL is needed.
  if (settings.baseUrl === '') {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 409 });
  }
  try {
    const sources = withoutLocalSource(await listSources(toConnection(settings)));
    return NextResponse.json({ sources });
  } catch (err) {
    const message =
      err instanceof SuwayomiError
        ? err.message
        : `Suwayomi request failed: ${(err as Error).message}`;
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
