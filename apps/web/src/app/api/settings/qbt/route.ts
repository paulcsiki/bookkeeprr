import { NextResponse } from 'next/server';
import { zodErrorMessage } from '@/server/util/zod-error';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { QbtConnectionPutBody } from '@/server/openapi/schemas/settings';
import { resolveSecret, sameQbtEndpoint } from '@/server/torrent-clients/secrets';
import { requireAdmin } from '@/server/auth/require-admin';
import { recordAuditEvent } from '@/server/audit/record';
import { shallowDiff } from '@/server/audit/diff';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';

export async function GET(): Promise<Response> {
  const v = await qbtConnectionSetting.get();
  return NextResponse.json({
    host: v.host,
    port: v.port,
    username: v.username,
    password: v.password.length > 0 ? '****' : '',
    useHttps: v.useHttps,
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
  const parsed = QbtConnectionPutBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: zodErrorMessage(parsed.error) }, { status: 400 });
  }
  const before = await qbtConnectionSetting.get();
  // Blank/masked password keeps the stored one only for an unchanged endpoint;
  // otherwise it clears (same rule as PUT /api/settings/torrent-client).
  const r = resolveSecret(
    parsed.data.password,
    before.password,
    sameQbtEndpoint(parsed.data, before),
  );
  parsed.data.password = 'password' in r ? r.password : '';
  await qbtConnectionSetting.set(parsed.data);
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'settings.update',
    target: { kind: 'settings', id: 'qbt' },
    metadata: {
      changedFields: shallowDiff(
        before as unknown as Record<string, unknown>,
        parsed.data as unknown as Record<string, unknown>,
      ),
    },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });
  return NextResponse.json({ ok: true });
}
