import { NextResponse } from 'next/server';
import {
  searchProvidersSetting,
  SearchProvidersSchema,
} from '@/server/db/settings/search-providers';
import { requireAdmin } from '@/server/auth/require-admin';
import { recordAuditEvent } from '@/server/audit/record';
import { shallowDiff } from '@/server/audit/diff';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';

/** Admin only, like the settings page it serves. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const v = await searchProvidersSetting.get();
  return NextResponse.json(v);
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
  // Require the full, strict boolean shape on write — no partials, no extra keys.
  const parsed = SearchProvidersSchema.strict().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  }
  const before = await searchProvidersSetting.get();
  await searchProvidersSetting.set(parsed.data);
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'settings.update',
    target: { kind: 'settings', id: 'search-providers' },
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
