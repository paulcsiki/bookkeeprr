import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { listRecentTaskJobs } from '@/server/db/jobs';

export const dynamic = 'force-dynamic';

const LIMIT = 50;

/**
 * GET /api/jobs - admin-only. The 50 most recent user-facing background jobs
 * (scheduler housekeeping such as qbt_watch / indexer_poll is left out),
 * newest first, for the mobile Activity "Tasks" view. Payload and result JSON
 * are omitted; poll `GET /api/jobs/{id}` for a single job's full row.
 */
export async function GET(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const rows = await listRecentTaskJobs(LIMIT);
  return NextResponse.json({
    jobs: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      scheduledFor: r.scheduledFor.toISOString(),
      startedAt: r.startedAt?.toISOString() ?? null,
      finishedAt: r.finishedAt?.toISOString() ?? null,
      error: r.error,
      attempt: r.attempt,
    })),
  });
}
