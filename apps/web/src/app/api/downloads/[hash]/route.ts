import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import {
  getDownloadByAnyClientRef,
  deleteDownload,
  type DownloadClientKind,
} from '@/server/db/downloads';
import { getDownloadClient } from '@/server/download-clients';
import { getTorrentClient } from '@/server/torrent-clients';
import { ignoreClientRefs } from '@/server/downloads/adopt-ignore';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { logger } from '@/server/logger';
import { DownloadDeleteQuery } from '@/server/openapi/schemas/downloads';

export const dynamic = 'force-dynamic';

/**
 * Cancel a download: remove it from its download client (with its files unless
 * `?deleteFiles=false`, which leaves the torrent in the client) AND delete our
 * download row so it leaves the activity feed. Both steps are best-effort and
 * idempotent - a torrent already gone from its client, or a row already removed, must
 * not block the other step, otherwise "Cancel" appears to do nothing.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ hash: string }> },
): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }
  const log = logger().child({ component: 'api.downloads.delete' });
  const parsedQuery = DownloadDeleteQuery.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!parsedQuery.success) {
    return NextResponse.json({ message: 'Invalid query' }, { status: 400 });
  }
  const deleteFiles = parsedQuery.data.deleteFiles === 'true';

  const { hash: rawHash } = await params;
  // Suwayomi refs contain ':' which clients send percent-encoded.
  let hash = rawHash;
  try {
    hash = decodeURIComponent(rawHash);
  } catch {
    // keep the raw value
  }

  // Look the row up across every client; an unknown ref falls back to the active
  // torrent client (legacy behaviour: a torrent with no row is still removed).
  // A detached row no longer lives in any client, so only the row is cleared.
  const row = await getDownloadByAnyClientRef(hash);
  let kind: DownloadClientKind | null;
  if (row) kind = row.detachedAt ? null : row.client;
  else kind = (await getTorrentClient())?.kind ?? null;

  // Remove from the owning client (with files by default). Best-effort: if it's
  // already gone or the client is unconfigured, log and continue so we still
  // clear our row. `deleteFiles=false` only stops tracking it.
  if (kind !== null && deleteFiles) {
    try {
      await getDownloadClient(kind).remove(hash, { deleteFiles: true });
    } catch (err) {
      log.warn(
        { err: (err as Error).message, hash, client: kind },
        'client remove failed; clearing the download row anyway',
      );
    }
  }

  // Clear our row so the item disappears from the activity feed. A torrent
  // left in the client (deleteFiles=false, or a failed remove) must not be
  // picked up again by the adopt job.
  if (row) {
    if (!row.detachedAt) await ignoreClientRefs([row]);
    await deleteDownload(row.id);
  }

  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'download.delete',
    target: { kind: 'download', id: hash },
    metadata: { deleteFiles },
    context: auditContext(req),
  });
  return NextResponse.json({ ok: true });
}
