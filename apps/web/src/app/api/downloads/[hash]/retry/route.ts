import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { getDownloadByAnyClientRef } from '@/server/db/downloads';
import { retryFailedDownload } from '@/server/downloads/retry';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

/**
 * Re-search a failed download: retire the row, reject the release when it is
 * bad in itself (a stalled torrent or a health-rejected release), and queue a
 * release search for its series unless the series is unmonitored. Only `failed`
 * rows qualify; anything else is a 409 and left untouched.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ hash: string }> },
): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }

  const { hash: rawHash } = await params;
  // Suwayomi refs contain ':' which clients send percent-encoded.
  let hash = rawHash;
  try {
    hash = decodeURIComponent(rawHash);
  } catch {
    // keep the raw value
  }

  const row = await getDownloadByAnyClientRef(hash);
  if (!row) return NextResponse.json({ message: 'Download not found' }, { status: 404 });
  const notFailed = () =>
    NextResponse.json({ message: 'Only failed downloads can be retried' }, { status: 409 });
  if (row.status !== 'failed') return notFailed();

  const { seriesId, rejected, skipped } = await retryFailedDownload(row, { enqueue: true });
  // A concurrent retry claimed the row first.
  if (skipped) return notFailed();

  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'download.retry',
    target: { kind: 'download', id: hash },
    metadata: { seriesId, rejected },
    context: auditContext(req),
  });
  return NextResponse.json({ queued: seriesId !== null, rejected });
}
