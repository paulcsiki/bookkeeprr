import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { buildGroupSummaries } from '@/server/scan-groups';

export { type GroupFile, type GroupSummary } from '@/server/scan-groups';

export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<NextResponse> {
  // "Import from disk" is admin-only, like /api/library/import*.
  const auth = await requireAdmin(req);
  if ('status' in auth)
    return NextResponse.json({ message: auth.message }, { status: auth.status });

  const groups = await buildGroupSummaries();
  return NextResponse.json({ groups }, { status: 200 });
}
