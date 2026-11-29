import { NextResponse } from 'next/server';
import { failureKind } from '@bookkeeprr/logic';
import { requireAdmin } from '@/server/auth/require-admin';
import { listDownloadsByStatus } from '@/server/db/downloads';
import { enqueueSeriesSearch, retryFailedDownload } from '@/server/downloads/retry';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { logger } from '@/server/logger';
import { DownloadsRetryFailedBody } from '@/server/openapi/schemas/downloads';

export const dynamic = 'force-dynamic';

/**
 * Re-search every failed download (optionally only one failure kind). Each row
 * is retried like the per-download route; the release search is queued once
 * per distinct series.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }

  // The body is optional; an empty body means "every kind".
  let raw: unknown = {};
  const text = await req.text();
  if (text.trim() !== '') {
    try {
      raw = JSON.parse(text);
    } catch {
      return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
    }
  }
  const parsed = DownloadsRetryFailedBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid body' }, { status: 400 });
  }
  const { kind } = parsed.data;
  const log = logger().child({ component: 'api.downloads.retry-failed' });

  const rows = (await listDownloadsByStatus('failed')).filter(
    (r) => kind === undefined || failureKind(r.error) === kind,
  );
  const seriesIds = new Set<number>();
  let retried = 0;
  try {
    for (const row of rows) {
      // One bad row must not abort the batch: log it, leave it failed, move on.
      try {
        const { seriesId, skipped } = await retryFailedDownload(row, { enqueue: false });
        if (skipped) continue;
        retried += 1;
        if (seriesId !== null) seriesIds.add(seriesId);
      } catch (err) {
        log.error(
          { err: (err as Error).message, downloadId: row.id },
          'retry failed for download; skipping',
        );
      }
    }
  } finally {
    // Rows already superseded must never be left without their search.
    for (const seriesId of seriesIds) await enqueueSeriesSearch(seriesId);
  }

  const result = { retried, searches: seriesIds.size };
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'download.retry_bulk',
    metadata: { kind: kind ?? null, ...result },
    context: auditContext(req),
  });
  return NextResponse.json(result);
}
