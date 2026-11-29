import { NextResponse } from 'next/server';
import { getSeries } from '@/server/db/series';
import { isSuwayomiConfigured, suwayomiSetting, toConnection } from '@/server/db/settings/suwayomi';
import { LOCAL_SOURCE_ID, searchSource, SuwayomiError } from '@/server/integrations/suwayomi';
import { SuwayomiSearchQuery } from '@/server/openapi/schemas/suwayomi';
import { parseId, seriesTitle } from '@/server/suwayomi/link-api';
import { requireAdmin } from '@/server/auth/require-admin';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Search one Suwayomi source for the series (the manual link dialog). Admin
 * only, like the sources list and linking itself: each call scrapes a source.
 */
export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const seriesId = parseId((await ctx.params).id);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const parsed = SuwayomiSearchQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.message },
      { status: 400 },
    );
  }
  if (parsed.data.sourceId === LOCAL_SOURCE_ID) {
    return NextResponse.json({ error: 'the Local source cannot be searched' }, { status: 400 });
  }

  const series = await getSeries(seriesId);
  if (!series) return NextResponse.json({ error: 'series not found' }, { status: 404 });
  const settings = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(settings)) {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 409 });
  }

  const q = parsed.data.q?.trim() || seriesTitle(series);
  try {
    const results = await searchSource(toConnection(settings), parsed.data.sourceId, q);
    return NextResponse.json({ results });
  } catch (err) {
    const message =
      err instanceof SuwayomiError
        ? err.message
        : `Suwayomi request failed: ${(err as Error).message}`;
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
