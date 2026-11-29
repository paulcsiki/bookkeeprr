import { NextResponse } from 'next/server';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { getOrCreateCalendarFeedToken, rotateCalendarFeedToken } from '@/server/db/calendar-feed';
import { denyIfAgent } from '@/server/mcp/deny-agent';
import { resolvePublicOrigin } from '@/server/oauth/public-url';

export const dynamic = 'force-dynamic';

async function resolveUserId(req: Request): Promise<{ userId: number } | NextResponse> {
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (result.kind !== 'authenticated' || result.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  // The feed token is a long-lived credential in a URL: a personal API key
  // must not be able to read or rotate it.
  const refused = ownCredentialRefusal(
    result,
    'The calendar feed link can only be shown or replaced while signed in, not with an API key or agent.',
  );
  if (refused !== null) return refused;
  return { userId: result.actor.userId };
}

async function feedBody(req: Request, token: string) {
  const origin = await resolvePublicOrigin(req);
  const url = `${origin}/api/calendar/feed.ics?token=${encodeURIComponent(token)}`;
  return { token, url, webcalUrl: url.replace(/^https?:\/\//, 'webcal://') };
}

/** The caller's iCal feed link; the token is created on first use. */
export async function GET(req: Request): Promise<NextResponse> {
  const denied = denyIfAgent();
  if (denied !== null) return denied;
  const auth = await resolveUserId(req);
  if (auth instanceof NextResponse) return auth;
  const token = await getOrCreateCalendarFeedToken(auth.userId);
  return NextResponse.json(await feedBody(req, token));
}

/** Replace the caller's feed token; the previous link stops working. */
export async function POST(req: Request): Promise<NextResponse> {
  const denied = denyIfAgent();
  if (denied !== null) return denied;
  const auth = await resolveUserId(req);
  if (auth instanceof NextResponse) return auth;
  const token = await rotateCalendarFeedToken(auth.userId);
  return NextResponse.json(await feedBody(req, token));
}
