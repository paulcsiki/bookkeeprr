import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { jobs } from '@/server/db/schema';
import { requireAdmin } from '@/server/auth/require-admin';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * One job row (payload, result, error). Admin only: every route that hands
 * out a job id to poll (library scan, Suwayomi link proposals) is admin-only,
 * and job payloads carry paths and release details. 403 for members (which
 * does not sign the mobile app out), 401 when not signed in.
 */
export async function GET(req: Request, ctx: Ctx): Promise<NextResponse> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }
  const numId = Number.parseInt(id, 10);
  if (numId <= 0) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }
  const rows = await getDb().select().from(jobs).where(eq(jobs.id, numId)).limit(1);
  if (rows.length === 0) {
    return NextResponse.json({ error: 'not found' }, { status: 404 });
  }
  return NextResponse.json(rows[0], { status: 200 });
}
