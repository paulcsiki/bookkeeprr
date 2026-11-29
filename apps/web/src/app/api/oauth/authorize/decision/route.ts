import { NextResponse } from 'next/server';
import { OauthAuthorizeDecisionBody } from '@/server/openapi/schemas/oauth';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import {
  buildRedirect,
  requireCookieUser,
  validateAuthorizeParams,
} from '@/server/oauth/authorize';
import { createAuthCode } from '@/server/oauth/store';

export const dynamic = 'force-dynamic';

/** POST /api/oauth/authorize/decision - records the user's consent decision. */
export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCookieUser(req);
  if (user === null) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const origin = await resolvePublicOrigin(req);
  if (req.headers.get('origin') !== origin) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }
  if (user.mustChangePassword) {
    return NextResponse.json({ error: 'must_change_password' }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Body must be JSON' }, { status: 400 });
  }
  const parsed = OauthAuthorizeDecisionBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 422 },
    );
  }
  const b = parsed.data;
  const state = b.state ?? null;
  const v = await validateAuthorizeParams(
    {
      clientId: b.clientId,
      redirectUri: b.redirectUri,
      responseType: b.responseType,
      codeChallenge: b.codeChallenge,
      codeChallengeMethod: b.codeChallengeMethod,
      state,
      scope: b.scope ?? null,
      resource: b.resource ?? null,
    },
    origin,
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

  const actor = { kind: 'user' as const, userId: user.id, username: user.username };
  const target = { kind: 'oauth_client', id: v.client.clientId };
  const context = auditContext(req);

  if (b.decision === 'deny') {
    await recordAuditEvent({
      actor,
      action: 'oauth.deny',
      target,
      metadata: { client: v.client.clientName },
      context,
    });
    return NextResponse.json({
      redirectTo: buildRedirect(b.redirectUri, { error: 'access_denied', state }),
    });
  }

  const code = await createAuthCode({
    userId: user.id,
    clientId: v.client.id,
    redirectUri: b.redirectUri,
    codeChallenge: b.codeChallenge,
    access: b.access,
    days: b.days,
    resource: b.resource ?? null,
  });
  await recordAuditEvent({
    actor,
    action: 'oauth.authorize',
    target,
    metadata: { client: v.client.clientName, access: b.access, days: b.days },
    context,
  });
  return NextResponse.json({
    redirectTo: buildRedirect(b.redirectUri, { code, state, iss: origin }),
  });
}
