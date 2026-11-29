import { NextResponse } from 'next/server';
import { redactSecrets } from '@/server/util/redact-secrets';
import { requireAdmin } from '@/server/auth/require-admin';
import { getTorrentClient, TorrentClientError } from '@/server/torrent-clients';
import { getDownloadByClientRef } from '@/server/db/downloads';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ hash: string }> },
): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }

  const { hash: rawRef } = await params;
  // Suwayomi refs (`mangaId:chapterId`) arrive percent-encoded.
  const hash = safeDecode(rawRef);
  if (await getDownloadByClientRef('suwayomi', hash)) {
    return NextResponse.json(
      { error: 'Suwayomi downloads cannot be paused or resumed', code: 'not-supported' },
      { status: 409 },
    );
  }
  const client = await getTorrentClient();
  if (!client) {
    return NextResponse.json({ message: 'no torrent client configured' }, { status: 502 });
  }

  try {
    await client.resume(hash);
    await recordAuditEvent({
      actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
      action: 'download.resume',
      target: { kind: 'download', id: hash },
      context: auditContext(req),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message =
      err instanceof TorrentClientError ? redactSecrets(err.message) : `${client.label} error`;
    return NextResponse.json({ message }, { status: 502 });
  }
}
