import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { SuwayomiConfirmBody } from '@/server/openapi/schemas/suwayomi';
import {
  auditConfirm,
  confirmResponse,
  confirmSeriesLink,
  OWNED_THROUGH_NEEDS_SWITCH,
  parseId,
  readOptionalJson,
} from '@/server/suwayomi/link-api';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ seriesId: string }> };

/** Confirm the series' proposed (or rejected) link. */
export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const seriesId = parseId((await ctx.params).seriesId);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const raw = await readOptionalJson(req);
  const parsed = SuwayomiConfirmBody.safeParse(raw);
  if (raw === null || !parsed.success) {
    return NextResponse.json(
      { error: 'invalid payload', detail: parsed.success ? 'bad json' : parsed.error.message },
      { status: 400 },
    );
  }
  const { switchToChapters, ownedThroughChapter, mangaId } = parsed.data;
  if (ownedThroughChapter !== undefined && switchToChapters !== true) {
    return NextResponse.json(
      { error: 'invalid payload', detail: OWNED_THROUGH_NEEDS_SWITCH },
      { status: 400 },
    );
  }

  const input = { switchToChapters, ownedThroughChapter, expectedMangaId: mangaId };
  const outcome = await confirmSeriesLink(seriesId, input);
  if (outcome.kind === 'ok') {
    await auditConfirm(req, admin, 'suwayomi.link_confirm', seriesId, outcome, input);
  }
  return confirmResponse(outcome);
}
