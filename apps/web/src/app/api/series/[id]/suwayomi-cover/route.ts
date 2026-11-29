import { NextResponse } from 'next/server';
import { getLink } from '@/server/db/suwayomi-links';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { parseId } from '@/server/suwayomi/link-api';
import { resolveThumbnail, streamThumbnail } from '@/server/suwayomi/thumbnail';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * The cover of a series added from Suwayomi without a metadata match, for any
 * signed-in user. The image comes only from the series' own confirmed (or
 * broken) link, never from the request, so this is not an open proxy.
 */
export async function GET(_req: Request, ctx: Ctx): Promise<Response> {
  const seriesId = parseId((await ctx.params).id);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const link = await getLink(seriesId);
  // A proposed or rejected link is not the manga the user picked.
  if (!link || (link.status !== 'confirmed' && link.status !== 'broken')) {
    return NextResponse.json({ error: 'no Suwayomi cover' }, { status: 404 });
  }
  const settings = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(settings)) {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 503 });
  }
  const target =
    (link.thumbnailUrl ? resolveThumbnail(link.thumbnailUrl, settings.baseUrl) : null) ??
    resolveThumbnail(`/api/v1/manga/${link.mangaId}/thumbnail`, settings.baseUrl);
  if (target === null) {
    return NextResponse.json({ error: 'no Suwayomi cover' }, { status: 404 });
  }
  return streamThumbnail(settings, target);
}
