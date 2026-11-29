import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import type { z } from 'zod';
import { TotpEnableBody as Body } from '@/server/openapi/schemas/auth';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { confirmCurrentPassword } from '@/server/auth/sign-in-guard';
import { totpAlreadyEnabled } from '@/server/auth/two-factor-guards';
import { matchTotpStep, encryptSecret, hashRecoveryCode } from '@/server/auth/totp';
import { getUser, updateUserIf } from '@/server/db/users';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/me/totp/enable
 *
 * The user's own session or mobile Bearer token only (403 for a personal API
 * key or agent). Confirms the current password (403 wrong, 429 once the
 * signed-in budget is used up), verifies the code against the secret, then
 * persists the encrypted secret + hashed recovery codes. 409 while 2FA is
 * already on: re-enrolling means turning it off first.
 *
 * Body: { secret, code, recoveryCodes, currentPassword }
 * Returns: { ok: true }
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await authenticateRequest(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const refused = ownCredentialRefusal(auth);
  if (refused !== null) return refused;

  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  if (user.authSource !== 'local' || user.passwordHash === null) {
    return NextResponse.json(
      { message: 'Two-factor authentication is only available for local accounts.' },
      { status: 400 },
    );
  }

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  if (user.totpEnabledAt !== null) return totpAlreadyEnabled();

  // Throttled like sign-in: 403 for a wrong password, 429 once locked out.
  const wrongPassword = await confirmCurrentPassword(
    req,
    { ...user, passwordHash: user.passwordHash },
    body.currentPassword,
  );
  if (wrongPassword !== null) return wrongPassword;

  const step = matchTotpStep(body.secret, body.code);
  if (step === null) {
    return NextResponse.json({ message: 'Invalid code. Please try again.' }, { status: 422 });
  }

  // Guarded write: a concurrent enable that got there first is not overwritten.
  const written = await updateUserIf(user.id, (current) => current.totpEnabledAt === null, {
    totpSecretEncrypted: encryptSecret(body.secret),
    totpEnabledAt: new Date(),
    totpRecoveryCodesHashed: JSON.stringify(body.recoveryCodes.map(hashRecoveryCode)),
    // The enabling code is spent: it cannot then be replayed to sign in.
    totpLastStep: step,
  });
  if (written === null) return totpAlreadyEnabled();

  await recordAuditEvent({
    actor: await auditActor(req),
    action: 'totp.enable',
    target: { kind: 'user', id: String(user.id) },
    context: auditContext(req),
  });

  return NextResponse.json({ ok: true });
}
