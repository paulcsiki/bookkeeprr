import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/require-admin';
import { publicUrlSetting } from '@/server/db/settings/public-url';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import { recordAuditEvent } from '@/server/audit/record';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';

export const dynamic = 'force-dynamic';

// Origin only: http(s), no path beyond "/", no query or fragment.
const PutBody = z
  .object({
    url: z
      .string()
      .url()
      .refine(
        (v) => {
          const u = new URL(v);
          return (
            (u.protocol === 'http:' || u.protocol === 'https:') &&
            (u.pathname === '/' || u.pathname === '') &&
            u.search === '' &&
            u.hash === ''
          );
        },
        { message: 'must be an http(s) origin with no path' },
      )
      .nullable(),
  })
  .strict();

export async function GET(req: Request): Promise<NextResponse> {
  const { url } = await publicUrlSetting.get();
  return NextResponse.json({ url, effective: await resolvePublicOrigin(req) });
}

export async function PUT(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const parsed = PutBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid body', issues: parsed.error.issues },
      { status: 422 },
    );
  }
  const prev = await publicUrlSetting.get();
  const next = parsed.data.url === null ? null : new URL(parsed.data.url).origin;
  await publicUrlSetting.set({ url: next });
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'settings.update',
    target: { kind: 'settings', id: 'public-url' },
    metadata: { from: prev.url, to: next },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });
  return NextResponse.json({ url: next, effective: await resolvePublicOrigin(req) });
}
