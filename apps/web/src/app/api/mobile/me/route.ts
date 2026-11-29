import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/server/mobile/bearer-middleware';
import { mobileKnownDeviceIfMissing } from '@/server/auth/known-device';
import { avatarUrlFor } from '@/lib/avatar-url';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mobile/me — the current user's identity for a mobile (bearer-token)
 * client. The cookie-based /api/auth/me ignores bearer auth, so mobile had no
 * way to learn the real display name / email and fell back to a synthetic
 * identity derived from the server URL. This resolves the bearer token to the
 * owning user and returns the fields the app needs for the account header
 * (display name + email for the Gravatar lookup).
 *
 * `knownDeviceToken` is included only when the app sent no valid
 * X-Bookkeeprr-Device header for this user (an install that signed in
 * before known devices existed), or one shared by all of the user's
 * installs: the app keeps it like the one sign-in returns, so a lockout
 * cannot keep it out later. It is opportunistic: every such token of the
 * user shares one failure budget (only a full sign-in earns a budget of its
 * own), so minting installs buys a stolen credential no extra guesses.
 */
export async function GET(req: Request): Promise<NextResponse> {
  const auth = await authenticateBearer(req);
  if (auth.kind !== 'authenticated') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const u = auth.user;
  const knownDeviceToken = await mobileKnownDeviceIfMissing(req, u, auth.installId);
  return NextResponse.json({
    id: u.id,
    username: u.username,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    role: u.role,
    // Mirror /api/users + dashboard-agg's avatarUrlFor: expose the per-user
    // avatar route when an avatar is set, else null.
    avatarUrl: avatarUrlFor(u),
    ...(knownDeviceToken !== null ? { knownDeviceToken } : {}),
  });
}
