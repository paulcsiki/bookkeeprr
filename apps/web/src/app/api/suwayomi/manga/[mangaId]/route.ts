import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { isSuwayomiConfigured, suwayomiSetting, toConnection } from '@/server/db/settings/suwayomi';
import {
  getMangaDetail,
  SuwayomiError,
  type SuwayomiMangaDetail,
} from '@/server/integrations/suwayomi';

export const dynamic = 'force-dynamic';

export const MANGA_DETAIL_TTL_MS = 10 * 60_000;

const cache = new Map<number, { at: number; detail: SuwayomiMangaDetail }>();

export function __clearMangaDetailCacheForTests(): void {
  cache.clear();
}

type Ctx = { params: Promise<{ mangaId: string }> };

/**
 * One Suwayomi manga with its source and chapter count (Discover detail).
 * Admin only. The lookup refreshes the chapter list on the source, so
 * successful results are cached for a few minutes.
 */
export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const raw = (await ctx.params).mangaId;
  const mangaId = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(mangaId) || mangaId <= 0) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }
  const settings = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(settings)) {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 409 });
  }

  const hit = cache.get(mangaId);
  if (hit && Date.now() - hit.at < MANGA_DETAIL_TTL_MS) return NextResponse.json(hit.detail);

  try {
    const detail = await getMangaDetail(toConnection(settings), mangaId);
    cache.set(mangaId, { at: Date.now(), detail });
    return NextResponse.json(detail);
  } catch (err) {
    if (err instanceof SuwayomiError && err.code === 'not-found') {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    const message =
      err instanceof SuwayomiError
        ? err.message
        : `Suwayomi request failed: ${(err as Error).message}`;
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
