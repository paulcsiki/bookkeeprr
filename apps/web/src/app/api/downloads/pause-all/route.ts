import { NextResponse } from 'next/server';
import { redactSecrets } from '@/server/util/redact-secrets';
import { requireAdmin } from '@/server/auth/require-admin';
import { getTorrentClient, TorrentClientError } from '@/server/torrent-clients';
import { CONTENT_TYPES } from '@/server/content-type';
import { getQbtCategory } from '@/server/content-type/paths';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }

  const client = await getTorrentClient();
  if (!client) {
    return NextResponse.json({ message: 'no torrent client configured' }, { status: 502 });
  }

  try {
    const categories = await Promise.all(CONTENT_TYPES.map((t) => getQbtCategory(t)));
    await client.pauseAll([...new Set(categories)]);
    await recordAuditEvent({
      actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
      action: 'download.pause_all',
      context: auditContext(req),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message =
      err instanceof TorrentClientError ? redactSecrets(err.message) : `${client.label} error`;
    return NextResponse.json({ message }, { status: 502 });
  }
}
