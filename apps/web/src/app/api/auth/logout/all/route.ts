import { NextRequest, NextResponse } from 'next/server';
import { getSessionByToken } from '@/server/db/sessions';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { getUser } from '@/server/db/users';
import type { UserRow } from '@/server/db/schema';
import { clearSessionCookie, readSessionCookie } from '@/server/auth/session-cookie';
import {
  hasFullKnownDevice,
  rememberWebDevice,
  signKnownDeviceToken,
} from '@/server/auth/known-device';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { denyIfAgent } from '@/server/mcp/deny-agent';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

const REFUSED =
  'Signing out everywhere is only possible while signed in, not with an API key or agent.';

function unauthorized(): NextResponse {
  return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
}

/**
 * Sign out everywhere: every session, mobile bearer token, AI agent grant,
 * unredeemed exchange / pair code and known-device token of the user, and the
 * calendar feed link is replaced. Only the user's own sign-in may ask: a
 * browser session cookie or the mobile app's Bearer token. A personal API key
 * or an AI agent gets 403 (it acts on the user's behalf and must not be able
 * to cut the user off). The caller is signed out too.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const denied = denyIfAgent();
  if (denied !== null) return NextResponse.json({ message: REFUSED }, { status: 403 });

  const token = readSessionCookie(req);
  if (token !== null) return signOutBrowser(req, token);

  // No session cookie: the mobile app's Bearer token is the only other
  // credential accepted. Forward-auth browsers always carry the session
  // cookie the proxy minted for them.
  const nextReq = req instanceof NextRequest ? req : new NextRequest(req);
  const auth = await authenticateRequest(nextReq, { createForwardAuthSession: false });
  if (auth.kind !== 'authenticated' || auth.actor === 'system') return unauthorized();
  const refused = ownCredentialRefusal(auth, REFUSED);
  if (refused !== null) return refused;
  if (auth.credential !== 'mobile') return unauthorized();
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) return unauthorized();

  // Checked before the revocation below invalidates it.
  const fullDevice = await hasFullKnownDevice(req, user);
  await revokeAll(req, user);

  // Every known-device token was revoked too. This phone is the one that
  // asked, so it stays known (same rule as the browser below): a full token
  // if it held one, else an opportunistic one on the shared budget.
  const current = await getUser(user.id);
  const body: { ok: true; knownDeviceToken?: string } = { ok: true };
  if (current !== null && current.passwordHash !== null) {
    body.knownDeviceToken = await signKnownDeviceToken(current, { opportunistic: !fullDevice });
  }
  return NextResponse.json(body);
}

async function revokeAll(req: Request, user: UserRow): Promise<void> {
  // Every session, mobile bearer token, AI agent connection and known device.
  await signOutEverywhere(user.id, {}, { rotateCalendarFeed: true });
  await recordAuditEvent({
    actor: { kind: 'user', userId: user.id, username: user.username },
    action: 'session.revoke_all',
    target: { kind: 'user', id: String(user.id) },
    context: auditContext(req),
  });
}

async function signOutBrowser(req: Request, token: string): Promise<NextResponse> {
  const session = await getSessionByToken(token);
  if (session === null || session.expiresAt <= new Date()) return unauthorized();
  const user = await getUser(session.userId);
  if (user === null || user.disabled) return unauthorized();

  // Checked before the revocation below invalidates it.
  const fullDevice = await hasFullKnownDevice(req, user);
  await revokeAll(req, user);

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  // Every known-device token was revoked too. This browser is the one that
  // asked, so it stays known: it can sign back in even while someone else
  // has the account locked out. A session alone (no full known device) proves
  // no sign-in of its own, so it gets an opportunistic token on the shared
  // budget: a stolen cookie must not trade itself for a fresh one.
  await rememberWebDevice(res, await getUser(user.id), req, {
    remember: session.remember,
    opportunistic: !fullDevice,
  });
  return res;
}
