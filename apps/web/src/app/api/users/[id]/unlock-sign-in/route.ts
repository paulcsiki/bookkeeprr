import { NextResponse } from 'next/server';
import { getUser } from '@/server/db/users';
import { requireAdmin } from '@/server/auth/require-admin';
import { isDelegatedCredential } from '@/server/auth/session-middleware';
import { clearAccountLockout } from '@/server/auth/sign-in-limiter';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/users/{id}/unlock-sign-in - admin only. Clears the in-memory
 * sign-in lockout of one account (and of its known devices and signed-in
 * password checks), so a user someone else locked out by guessing can sign
 * in again without waiting or a server restart. Per-IP budgets stay.
 */
export async function POST(req: Request, ctx: Ctx): Promise<NextResponse> {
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

  // An admin's lockout protects admin access: only an admin's own sign-in may
  // lift it, never a personal API key or AI agent.
  if (target.role === 'admin' && isDelegatedCredential(auth.auth)) {
    return NextResponse.json(
      {
        message:
          "An admin's sign-in can only be unlocked while signed in, not with an API key or agent.",
      },
      { status: 403 },
    );
  }

  const wasLocked = clearAccountLockout(target.username, target.id);
  await recordAuditEvent({
    actor: { kind: 'user', userId: auth.user.id, username: auth.user.username },
    action: 'user.unlock_sign_in',
    target: { kind: 'user', id: String(target.id) },
    context: auditContext(req),
    metadata: { wasLocked },
  });

  return NextResponse.json({ ok: true, wasLocked });
}
