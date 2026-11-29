import { NextResponse } from 'next/server';
import { zodErrorMessage } from '@/server/util/zod-error';
import { requireAdmin } from '@/server/auth/require-admin';
import { recordAuditEvent } from '@/server/audit/record';
import { shallowDiff } from '@/server/audit/diff';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';
import { TORRENT_CLIENT_LABEL, torrentClientSetting } from '@/server/db/settings/torrent-client';
import { countLeftovers, saveTorrentClientSettings } from '@/server/torrent-clients/switch';
import { TorrentClientPutBody } from '@/server/openapi/schemas/settings';

const MASK = '****';

export async function GET(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  const s = await torrentClientSetting.get();
  // Live count (what the client still holds); the DB count if it can't be reached.
  const leftoverCount = s.kind === null ? 0 : await countLeftovers(s.kind, s);
  return NextResponse.json({
    ...s,
    qbittorrent: {
      ...s.qbittorrent,
      password: s.qbittorrent.password.length > 0 ? MASK : '',
    },
    rtorrent: { ...s.rtorrent, password: s.rtorrent.password.length > 0 ? MASK : '' },
    leftoverCount,
  });
}

export async function PUT(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const parsed = TorrentClientPutBody.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: zodErrorMessage(parsed.error) }, { status: 400 });
  const { confirmClearOld, deleteOldData, ...next } = parsed.data;

  const before = await torrentClientSetting.get();
  const outcome = await saveTorrentClientSettings(next, { confirmClearOld, deleteOldData });

  if (!outcome.ok) {
    const label = TORRENT_CLIENT_LABEL[before.kind as keyof typeof TORRENT_CLIENT_LABEL];
    const message =
      outcome.reason === 'active'
        ? `${outcome.count} torrents still downloading in ${label} - wait for them to finish or remove them`
        : `Switching removes the ${outcome.count} torrents bookkeeprr added to ${label}`;
    return NextResponse.json(
      { reason: outcome.reason, count: outcome.count, message },
      { status: 409 },
    );
  }

  const after = await torrentClientSetting.get();
  // shallowDiff records only the names of changed top-level fields, never values,
  // so passwords never reach the audit log.
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'settings.update',
    target: { kind: 'settings', id: 'torrent-client' },
    metadata: {
      changedFields: shallowDiff(
        before as unknown as Record<string, unknown>,
        after as unknown as Record<string, unknown>,
      ),
    },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });
  return NextResponse.json({
    ok: true,
    cleared: outcome.cleared,
    clearErrors: outcome.clearErrors,
  });
}
