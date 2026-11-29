import { NextResponse } from 'next/server';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import { requireCookieUser, validateAuthorizeParams } from '@/server/oauth/authorize';
import { GRANT_DAYS } from '@/server/oauth/store';

export const dynamic = 'force-dynamic';

/** GET /api/oauth/authorize/request - validates an authorization request for the consent page. */
export async function GET(req: Request): Promise<NextResponse> {
  const user = await requireCookieUser(req);
  if (user === null) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  if (user.mustChangePassword) {
    return NextResponse.json({ error: 'must_change_password' }, { status: 403 });
  }
  const q = new URL(req.url).searchParams;
  const v = await validateAuthorizeParams(
    {
      clientId: q.get('client_id') ?? '',
      redirectUri: q.get('redirect_uri') ?? '',
      responseType: q.get('response_type') ?? '',
      codeChallenge: q.get('code_challenge') ?? '',
      codeChallengeMethod: q.get('code_challenge_method') ?? '',
      state: q.get('state'),
      scope: q.get('scope'),
      resource: q.get('resource'),
    },
    await resolvePublicOrigin(req),
  );
  if (!v.ok) {
    return NextResponse.json(
      {
        error: v.error,
        description: 'description' in v ? v.description : v.error,
        redirectable: v.redirectable,
      },
      { status: 400 },
    );
  }
  return NextResponse.json({
    client: {
      name: v.client.clientName,
      redirectHost: new URL(q.get('redirect_uri') ?? '').host,
      clientUri: v.client.clientUri,
    },
    requestedAccess: v.requestedAccess,
    user: { username: user.username, role: user.role },
    durations: [...GRANT_DAYS],
  });
}
