import { NextResponse } from 'next/server';
import { extractBearerToken } from '@/server/mobile/bearer-middleware';
import { resolveBearerToken, revokeMobileToken } from '@/server/mobile/tokens';
import { unregisterPushDevice } from '@/server/mobile/push-unregister';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/auth/logout (Bearer) - the app's own sign-out: deletes the
 * token (and its refresh token) the request was made with, so it stops working
 * on the server too. Other devices are untouched. An optional JSON body
 * `{ device_token }` also removes this install's push registration, so the
 * phone stops receiving the account's notifications. 200 `{ ok: true }`; 401
 * when the Bearer token is missing or no longer valid.
 */
export async function POST(req: Request): Promise<Response> {
  const token = extractBearerToken(req.headers.get('authorization'));
  const resolved = token === null ? null : await resolveBearerToken(token);
  if (token === null || resolved === null) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  // Revoke first: the token must stop working even if the push cleanup below
  // is slow or fails.
  await revokeMobileToken(token);
  const body = (await req.json().catch(() => null)) as { device_token?: unknown } | null;
  const deviceToken = body?.device_token;
  if (typeof deviceToken === 'string' && deviceToken.length > 0 && deviceToken.length <= 4096) {
    try {
      await unregisterPushDevice(resolved.userId, deviceToken);
    } catch {
      // Best effort: the sign-out itself has already happened.
    }
  }
  return NextResponse.json({ ok: true });
}
