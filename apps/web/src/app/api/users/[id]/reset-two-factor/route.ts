import { NextResponse } from 'next/server';
import { getUser } from '@/server/db/users';
import { clearTwoFactor } from '@/server/auth/two-factor-reset';
import { requireAdmin } from '@/server/auth/require-admin';
import { isDelegatedCredential } from '@/server/auth/session-middleware';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Admin recovery for a user who lost their authenticator and recovery codes:
 * turns two-factor off for that account (secret, recovery codes and last
 * accepted step are cleared; pending two-factor challenges and remembered
 * devices are invalidated). The user signs in with their password and can
 * enroll again from Account > Security. Admin's own sign-in only: a personal
 * API key or AI agent gets 403, so a leaked key cannot strip a second factor.
 */
export async function POST(req: Request, ctx: Ctx): Promise<NextResponse> {
  const auth = await requireAdmin(req);
  if ('status' in auth)
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (isDelegatedCredential(auth.auth)) {
    return NextResponse.json(
      { message: 'Two-factor can only be reset while signed in, not with an API key or agent.' },
      { status: 403 },
    );
  }

  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  }
  const target = await getUser(Number(id));
  if (target === null) {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }
  if (target.id === auth.user.id) {
    return NextResponse.json(
      { message: 'Use Account > Security to turn off your own two-factor.' },
      { status: 409 },
    );
  }
  if (target.totpEnabledAt === null && target.totpSecretEncrypted === null) {
    return NextResponse.json(
      { message: 'Two-factor is not turned on for this user.' },
      { status: 409 },
    );
  }

  await clearTwoFactor(target.id);

  await recordAuditEvent({
    actor: { kind: 'user', userId: auth.user.id, username: auth.user.username },
    action: 'totp.reset',
    target: { kind: 'user', id: String(target.id) },
    metadata: { username: target.username },
    context: auditContext(req),
  });

  return NextResponse.json({ ok: true });
}
