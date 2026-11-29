import { NextResponse } from 'next/server';
import { UserPatchBody as PatchBody } from '@/server/openapi/schemas/users';
import {
  deleteUserKeepingAnAdmin,
  getUser,
  LAST_ADMIN_MESSAGE,
  updateUserKeepingAnAdmin,
} from '@/server/db/users';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { requireAdmin } from '@/server/auth/require-admin';
import { isDelegatedCredential } from '@/server/auth/session-middleware';
import { recordAuditEvent } from '@/server/audit/record';
import { shallowDiff } from '@/server/audit/diff';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx): Promise<NextResponse> {
  const auth = await requireAdmin(req);
  if ('status' in auth)
    return NextResponse.json({ message: auth.message }, { status: auth.status });

  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  }
  const target = await getUser(Number(id));
  if (target === null) {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = PatchBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  // A personal API key or AI agent never promotes anyone to admin.
  if (parsed.data.role === 'admin' && isDelegatedCredential(auth.auth)) {
    return NextResponse.json(
      { message: 'Admins can only be promoted while signed in, not with an API key or agent.' },
      { status: 403 },
    );
  }

  // Nor demote, disable or re-enable an admin: who holds admin access is
  // decided by an admin's own sign-in.
  if (
    target.role === 'admin' &&
    isDelegatedCredential(auth.auth) &&
    (parsed.data.role === 'user' || parsed.data.disabled !== undefined)
  ) {
    return NextResponse.json(
      {
        message:
          'Admins can only be demoted, disabled or re-enabled while signed in, not with an API key or agent.',
      },
      { status: 403 },
    );
  }

  // Self-disable guard
  if (parsed.data.disabled === true && target.id === auth.user.id) {
    return NextResponse.json({ message: 'Cannot disable your own account' }, { status: 409 });
  }

  // Last-admin guard: checked and written under one lock so concurrent
  // demotions / disables cannot both pass and leave no admin.
  const result = await updateUserKeepingAnAdmin(target.id, parsed.data);
  if (result === 'not-found') {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }
  if (result === 'last-admin') {
    const verb = parsed.data.role === 'user' ? 'demote' : 'disable';
    return NextResponse.json(
      { message: `Cannot ${verb} the last admin. ${LAST_ADMIN_MESSAGE}` },
      { status: 409 },
    );
  }

  if (parsed.data.disabled === true) {
    // Everything that would otherwise come back on re-enable: sessions, mobile
    // tokens, sign-in codes, agent grants. Personal API keys stay.
    await signOutEverywhere(target.id, {}, { rotateCalendarFeed: false });
  }

  const after = await getUser(target.id);
  const changedFields = shallowDiff(
    (target ?? {}) as unknown as Record<string, unknown>,
    (after ?? {}) as unknown as Record<string, unknown>,
  );
  await recordAuditEvent({
    actor: { kind: 'user', userId: auth.user.id, username: auth.user.username },
    action: 'user.update',
    target: { kind: 'user', id: String(target.id) },
    metadata: { changedFields },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, ctx: Ctx): Promise<NextResponse> {
  const auth = await requireAdmin(req);
  if ('status' in auth)
    return NextResponse.json({ message: auth.message }, { status: auth.status });

  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  }
  const target = await getUser(Number(id));
  if (target === null) {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }

  if (target.id === auth.user.id) {
    return NextResponse.json({ message: 'Cannot delete your own account' }, { status: 409 });
  }

  // Who holds admin access is decided by an admin's own sign-in: a personal
  // API key or AI agent may delete members, never an admin.
  if (target.role === 'admin' && isDelegatedCredential(auth.auth)) {
    return NextResponse.json(
      { message: 'Admins can only be deleted while signed in, not with an API key or agent.' },
      { status: 403 },
    );
  }

  // Last-admin guard: checked and deleted under one lock (see PATCH).
  const result = await deleteUserKeepingAnAdmin(target.id);
  if (result === 'not-found') {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }
  if (result === 'last-admin') {
    return NextResponse.json(
      { message: `Cannot delete the last admin. ${LAST_ADMIN_MESSAGE}` },
      { status: 409 },
    );
  }
  await recordAuditEvent({
    actor: { kind: 'user', userId: auth.user.id, username: auth.user.username },
    action: 'user.delete',
    target: { kind: 'user', id: String(target.id) },
    metadata: { deletedUsername: target.username },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });
  return new NextResponse(null, { status: 204 });
}
