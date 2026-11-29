import { NextResponse } from 'next/server';
import { z } from 'zod';
import { anonymousBlocked, noteAnonymousMiss } from '@/server/auth/anonymous-token-limiter';
import { signInClientIp } from '@/server/auth/sign-in-guard';
import { getUser } from '@/server/db/users';
import { cleanDeviceName } from '@/server/mobile/pair-status';
import {
  revokeMobileToken,
  rotateRefreshTokenDetailed,
  validateBearerToken,
} from '@/server/mobile/tokens';

export const dynamic = 'force-dynamic';

const Body = z.object({
  refreshToken: z.string().min(1).max(512),
  // Optional; labels an install that has no label yet. Typed loosely, never a reason to refuse.
  device_name: z.unknown().optional(),
});

/**
 * POST /api/mobile/auth/refresh - anonymous; the refresh token is the
 * credential. Trades a refresh token for a fresh `{ token, refreshToken,
 * expiresAt }` pair (90 days from now) for the same install; the old pair
 * stops working at once; the old refresh token is single use, but a replay within
 * 60 seconds (a lost response) returns another fresh pair. An app that refreshes before its token
 * expires stays signed in for as long as it is used. Builds that never call
 * this keep working until their 90-day token expires.
 *
 * Rate limited per client address (a large miss budget, so a shared proxy address is not locked out): 429 with `Retry-After` after
 * repeated bad tokens.
 *
 * 401 `{ error: 'invalid_refresh_token' }` for an unknown, used or expired
 * refresh token, or when the account is disabled or deleted. 401
 * `{ error: 'invalid_refresh_token', code: 'sso-lifetime', message }` when the
 * install belongs to an identity-provider account and its absolute 7-day
 * lifetime has ended (pair again by scanning a new code).
 */
export async function POST(req: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

  // Anonymous route: its own, much larger miss budget (see the limiter). It
  // is checked on the miss path only, so a valid token always gets through
  // even while someone else on a shared address is over the budget.
  const keys = { ip: await signInClientIp(req) };

  const rotated = await rotateRefreshTokenDetailed(parsed.data.refreshToken, {
    backfillLabel: cleanDeviceName(parsed.data.device_name),
  });
  if (rotated.kind === 'sso-lifetime') {
    // A real token of an install past its absolute lifetime: not a guess, so
    // it does not count against the miss budget.
    return NextResponse.json(
      {
        error: 'invalid_refresh_token',
        code: 'sso-lifetime',
        message: 'This sign-in has reached its time limit. Scan a new code to sign in again.',
      },
      { status: 401 },
    );
  }
  if (rotated.kind === 'invalid') {
    const blocked = anonymousBlocked(keys.ip, parsed.data.refreshToken);
    if (blocked !== null) return blocked;
    noteAnonymousMiss(keys.ip, parsed.data.refreshToken);
    return NextResponse.json({ error: 'invalid_refresh_token' }, { status: 401 });
  }
  const issued = rotated.issued;
  const userId = await validateBearerToken(issued.token);
  const user = userId === null ? null : await getUser(userId);
  if (user === null || user.disabled) {
    await revokeMobileToken(issued.token);
    return NextResponse.json({ error: 'invalid_refresh_token' }, { status: 401 });
  }
  return NextResponse.json({
    token: issued.token,
    refreshToken: issued.refreshToken,
    expiresAt: issued.expiresAt.toISOString(),
  });
}
