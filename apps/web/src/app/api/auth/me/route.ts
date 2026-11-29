import { NextResponse } from 'next/server';
import { MeDeleteBody as DeleteBody } from '@/server/openapi/schemas/auth';
import { authenticateRequest } from '@/server/auth/session-middleware';
import {
  getUser,
  deleteUserKeepingAnAdmin,
  isLastEnabledAdmin,
  LAST_ADMIN_MESSAGE,
} from '@/server/db/users';
import { clearSessionCookie, readSessionCookie } from '@/server/auth/session-cookie';
import { getSessionByToken } from '@/server/db/sessions';
import { webKnownDeviceIfMissing } from '@/server/auth/known-device';
import { confirmCurrentPassword } from '@/server/auth/sign-in-guard';
import type { UserRow } from '@/server/db/schema';
import { avatarUrlFor } from '@/lib/avatar-url';

export const dynamic = 'force-dynamic';

/**
 * Resolve the requesting user via any user credential — session cookie (web)
 * or bearer token (mobile). The X-Api-Key 'system' actor has no user, so it
 * resolves to null (the mobile 2FA screen loads its account via this route).
 */
async function resolveUser(req: Request): Promise<UserRow | null> {
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (result.kind !== 'authenticated' || result.actor === 'system') return null;
  return getUser(result.actor.userId);
}

export async function GET(req: Request): Promise<NextResponse> {
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  const user =
    result.kind === 'authenticated' && result.actor !== 'system'
      ? await getUser(result.actor.userId)
      : null;
  if (user === null || user.disabled) return NextResponse.json({ user: null });
  const res = NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
      avatarUrl: avatarUrlFor(user),
      authSource: user.authSource,
      totpEnabledAt: user.totpEnabledAt ? user.totpEnabledAt.getTime() : null,
      soleAdmin: await isLastEnabledAdmin(user),
    },
  });
  // A browser signed in before known devices existed (or that lost the
  // cookie) becomes one now, so a lockout cannot keep it out later.
  if (result.kind === 'authenticated' && result.via === 'session') {
    const token = readSessionCookie(req);
    const session = token === null ? null : await getSessionByToken(token);
    if (session !== null) await webKnownDeviceIfMissing(res, req, user, session);
  }
  return res;
}

export async function DELETE(req: Request): Promise<NextResponse> {
  const user = await resolveUser(req);
  if (user === null || user.disabled) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  // OIDC / forward-auth accounts have no local password to confirm against.
  if (user.authSource !== 'local' || user.passwordHash === null) {
    return NextResponse.json(
      { message: 'Password confirmation not available for non-local accounts' },
      { status: 400 },
    );
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = DeleteBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'currentPassword required' }, { status: 400 });
  }

  // Throttled on the signed-in budget (see confirmCurrentPassword).
  const refused = await confirmCurrentPassword(
    req,
    { ...user, passwordHash: user.passwordHash },
    parsed.data.currentPassword,
    'Current password incorrect',
  );
  if (refused !== null) return refused;

  // Never delete the only enabled admin: nobody could manage the server after.
  // Checked after the password so the answer is not an unauthenticated probe,
  // and under the same lock as the delete so two admins deleting themselves
  // at once cannot both pass. Sessions + FK cascade data go with the row.
  const result = await deleteUserKeepingAnAdmin(user.id);
  if (result === 'last-admin') {
    return NextResponse.json(
      { message: `You can't delete your account. ${LAST_ADMIN_MESSAGE}` },
      { status: 409 },
    );
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
