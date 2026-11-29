import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { hashSessionToken, listSessionsForUser } from '@/server/db/sessions';
import { readSessionCookie } from '@/server/auth/session-cookie';

export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<NextResponse> {
  // Any user credential works — session cookie (web) or bearer token (mobile).
  // The 'system' X-Api-Key actor has no user, so it cannot list sessions.
  const auth = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  // `current` is only meaningful for cookie callers — a mobile bearer caller
  // has no current WEB session, so nothing is marked current.
  const cookieToken = readSessionCookie(req);
  const cookieHash = cookieToken === null ? null : hashSessionToken(cookieToken);

  const rows = await listSessionsForUser(auth.actor.userId);
  const result = rows.map((s) => ({
    // Sessions are stored by token hash; the id is a prefix of that hash.
    id: s.token.slice(0, 12),
    createdAt: s.createdAt.toISOString(),
    lastSeenAt: s.lastSeenAt.toISOString(),
    userAgent: s.userAgent ?? null,
    ipAddress: s.ipAddress ?? null,
    current: cookieHash !== null && s.token === cookieHash,
  }));

  return NextResponse.json({ sessions: result });
}
