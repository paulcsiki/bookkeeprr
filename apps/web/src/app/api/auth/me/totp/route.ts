import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import type { z } from 'zod';
import { PasswordConfirmBody as DeleteBody } from '@/server/openapi/schemas/auth';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { confirmCurrentPassword } from '@/server/auth/sign-in-guard';
import { getUser, updateUser } from '@/server/db/users';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/auth/me/totp
 *
 * The user's own session or mobile Bearer token only (403 for a personal
 * API key or agent). Verifies the user's local password, then clears all
 * TOTP columns (disabling 2FA).
 *
 * Body: { password: string }
 * Returns: { ok: true }
 */
export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const auth = await authenticateRequest(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const notOwn = ownCredentialRefusal(auth);
  if (notOwn !== null) return notOwn;

  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  // OIDC users have no password — disable is not supported.
  if (user.authSource !== 'local' || user.passwordHash === null) {
    return NextResponse.json(
      { message: 'Password verification is not available for this account type.' },
      { status: 400 },
    );
  }

  let body: z.infer<typeof DeleteBody>;
  try {
    body = DeleteBody.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  // Throttled like sign-in: 403 for a wrong password, 429 once locked out.
  const refused = await confirmCurrentPassword(
    req,
    { ...user, passwordHash: user.passwordHash },
    body.password,
  );
  if (refused !== null) return refused;

  await updateUser(user.id, {
    totpSecretEncrypted: null,
    totpEnabledAt: null,
    totpRecoveryCodesHashed: null,
    totpLastStep: null,
  });

  await recordAuditEvent({
    actor: await auditActor(req),
    action: 'totp.disable',
    target: { kind: 'user', id: String(user.id) },
    context: auditContext(req),
  });

  return NextResponse.json({ ok: true });
}
