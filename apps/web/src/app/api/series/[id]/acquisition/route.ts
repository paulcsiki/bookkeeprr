import { type NextRequest, NextResponse } from 'next/server';
import { requireUserId } from '@/server/auth/require-user';
import { getSeriesAcquisition } from '@/server/acquisition/series-acquisition';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

async function resolveId(ctx: Ctx): Promise<number | null> {
  const { id } = await ctx.params;
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const userId = await requireUserId(req);
  if (userId === null) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  }
  const id = await resolveId(ctx);
  if (id === null) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400, headers: NO_STORE });
  }
  const acquisition = await getSeriesAcquisition(id);
  if (!acquisition) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }
  return NextResponse.json(acquisition, { headers: NO_STORE });
}
