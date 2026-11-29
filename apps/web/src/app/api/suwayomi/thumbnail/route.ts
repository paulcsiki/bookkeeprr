import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { suwayomiSetting, isSuwayomiConfigured } from '@/server/db/settings/suwayomi';
import { resolveThumbnail, streamThumbnail } from '@/server/suwayomi/thumbnail';

export const dynamic = 'force-dynamic';

/**
 * Admin-only proxy for Suwayomi manga thumbnails (the browser cannot send
 * Suwayomi credentials). Only `/api/v1/manga/<id>/thumbnail` is reachable.
 */
export async function GET(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  const settings = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(settings)) {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 409 });
  }

  const u = new URL(req.url).searchParams.get('u');
  const target = u === null ? null : resolveThumbnail(u, settings.baseUrl);
  if (target === null) {
    return NextResponse.json({ error: 'invalid thumbnail url' }, { status: 400 });
  }
  return streamThumbnail(settings, target);
}
