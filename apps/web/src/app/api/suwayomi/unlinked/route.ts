import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { listUnlinkedSeries } from '@/server/db/suwayomi-links';
import { proxiedCoverUrl } from '@/server/images/allowlist';
import { seriesTitle } from '@/server/suwayomi/link-api';

export const dynamic = 'force-dynamic';

/** Manga and comic series without a Suwayomi link (or with a rejected proposal). */
export async function GET(req: Request): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const rows = await listUnlinkedSeries();
  return NextResponse.json({
    series: rows.map(({ series: s, rejected }) => ({
      id: s.id,
      title: seriesTitle(s),
      contentType: s.contentType,
      granularity: s.granularity,
      coverUrl: proxiedCoverUrl(s.coverUrl),
      rejected,
    })),
  });
}
