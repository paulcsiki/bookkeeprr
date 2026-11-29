import { NextResponse } from 'next/server';
import { UserResetPasswordBody as Body } from '@/server/openapi/schemas/users';
import { getUser, updateUser } from '@/server/db/users';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { logPasswordChange } from '@/server/auth/events';
import { getAgentContext } from '@/server/mcp/agent-context';
import { requireAdmin } from '@/server/auth/require-admin';
import { isDelegatedCredential, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { readSessionCookie } from '@/server/auth/session-cookie';
import { extractBearerToken } from '@/server/mobile/bearer-middleware';
import { recordAuditEvent } from '@/server/audit/record';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx): Promise<NextResponse> {
  const auth = await requireAdmin(req);
  if ('status' in auth)
    return NextResponse.json({ message: auth.message }, { status: auth.status });

  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  }
  // An AI agent must not take over (or lock out) the human it acts for.
  const agent = getAgentContext();
  if (agent !== null && agent.userId === Number(id)) {
    return NextResponse.json(
      { message: 'Not available to AI agents for your own account' },
      { status: 403 },
    );
  }
  // A personal API key must not reset its own owner's password: a leaked
  // admin key would take over the account and sign the owner out.
  if (Number(id) === auth.user.id) {
    const refused = ownCredentialRefusal(
      auth.auth,
      'Your own password can only be reset while signed in, not with an API key.',
    );
    if (refused !== null) return refused;
  }
  const target = await getUser(Number(id));
  if (target === null) {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }
  // A personal API key or AI agent must not reset any admin's password: that
  // would hand it a second admin account. Checked first, so a delegated caller
  // learns nothing about an admin's sign-in method.
  if (target.role === 'admin' && isDelegatedCredential(auth.auth)) {
    return NextResponse.json(
      {
        message:
          "An admin's password can only be reset while signed in, not with an API key or agent.",
      },
      { status: 403 },
    );
  }
  // Single sign-on and reverse-proxy accounts have no local password. Setting
  // one (with a forced change) would leave the user stuck: they cannot sign in
  // with it, and the change prompt would block their usual sign-in.
  if (target.authSource !== 'local') {
    return NextResponse.json(
      {
        message:
          target.authSource === 'oidc'
            ? 'This account signs in with single sign-on and has no password to reset.'
            : 'This account signs in through reverse-proxy sign-in and has no password to reset.',
      },
      { status: 409 },
    );
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }
  const policy = validatePasswordPolicy(parsed.data.newPassword);
  if (!policy.ok) {
    return NextResponse.json({ message: policy.reason }, { status: 400 });
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await updateUser(target.id, {
    passwordHash: newHash,
    // Passwords set by an agent or a personal API key must always be changed
    // at first sign-in.
    mustChangePassword: isDelegatedCredential(auth.auth)
      ? true
      : (parsed.data.mustChangePassword ?? true),
  });
  // Every session, mobile bearer token and AI agent connection of the
  // target is cut off. An admin resetting their own password keeps the
  // credential this request came with (like a self-service change).
  // Personal API keys are left alone; the reset dialog says so.
  const self = agent === null && target.id === auth.user.id;
  await signOutEverywhere(
    target.id,
    self
      ? {
          sessionToken: readSessionCookie(req),
          bearerToken: extractBearerToken(req.headers.get('authorization')),
        }
      : {},
    { rotateCalendarFeed: true },
  );
  logPasswordChange({
    userId: target.id,
    username: target.username,
    byUserId: auth.user.id,
    byUsername: auth.user.username,
    forced: true,
  });
  await recordAuditEvent({
    actor: { kind: 'user', userId: auth.user.id, username: auth.user.username },
    action: 'user.reset_password',
    target: { kind: 'user', id: String(target.id) },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });

  return NextResponse.json({ ok: true });
}
