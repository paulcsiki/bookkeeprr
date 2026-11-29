import { NextResponse } from 'next/server';
import {
  suwayomiSetting,
  SuwayomiSettingsSchema,
  isSuwayomiConfigured,
  type SuwayomiSettings,
} from '@/server/db/settings/suwayomi';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { enqueueJob } from '@/server/db/jobs';
import { clearSuwayomiTokens } from '@/server/integrations/suwayomi';
import { requireAdmin } from '@/server/auth/require-admin';
import { recordAuditEvent } from '@/server/audit/record';
import { shallowDiff } from '@/server/audit/diff';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';

export const dynamic = 'force-dynamic';

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const v = await suwayomiSetting.get();
  return NextResponse.json({ ...v, password: v.password.length > 0 ? '****' : '' });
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
  const parsed = SuwayomiSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  }

  const before = await suwayomiSetting.get();
  // Blank or masked password keeps the stored one (the GET route masks it),
  // but only for the same server: moving the base URL to another origin
  // without a new password clears it, so it is never sent elsewhere (the
  // test route applies the same rule).
  const keepPassword = parsed.data.password === '' || parsed.data.password === '****';
  const sameOrigin = originOf(parsed.data.baseUrl) === originOf(before.baseUrl);
  const next: SuwayomiSettings = {
    ...parsed.data,
    password: keepPassword ? (sameOrigin ? before.password : '') : parsed.data.password,
  };
  await suwayomiSetting.set(next);
  // Changed credentials must take effect now, not when a cached token expires.
  clearSuwayomiTokens();
  await ensureSuwayomiIndexer();

  // Propose links for every eligible series on first enable, and again when the
  // preferred sources change (the first-run flow saves the connection before any
  // sources can be chosen, so that first pass has nothing to search). One pass
  // covers both. It never touches confirmed or rejected links, and is idempotent
  // per series. Emptying the list proposes nothing, so it queues nothing.
  const sourceIds = (v: SuwayomiSettings): string =>
    JSON.stringify(v.preferredSources.map((p) => p.id));
  const firstEnable = !isSuwayomiConfigured(before) && isSuwayomiConfigured(next);
  const sourcesChanged =
    isSuwayomiConfigured(next) &&
    next.preferredSources.length > 0 &&
    sourceIds(before) !== sourceIds(next);
  const proposeJobId =
    firstEnable || sourcesChanged ? await enqueueJob('suwayomi_link_propose', { all: true }) : null;

  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'settings.update',
    target: { kind: 'settings', id: 'suwayomi' },
    // Field names only: values (and so the password) never reach the audit log.
    metadata: {
      changedFields: shallowDiff(
        before as unknown as Record<string, unknown>,
        next as unknown as Record<string, unknown>,
      ),
    },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });
  return NextResponse.json({ ok: true, proposeJobId });
}
