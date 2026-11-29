import { NextResponse } from 'next/server';
import { z } from 'zod';
import { consumeExchangeCode, pruneExpiredExchangeCodes } from '@/server/mobile/exchange-codes';
import {
  e2eBypassCode,
  isE2eLoginBypassEnabled,
  resolveE2eBypassUserId,
} from '@/server/mobile/e2e-login-bypass';
import { issueMobileToken } from '@/server/mobile/tokens';
import { getUser } from '@/server/db/users';
import {
  derivePairDevice,
  recordPairDone,
  recordPairFailed,
  recordPairScanned,
  type PairFailureReason,
} from '@/server/mobile/pair-status';
import { logger } from '@/server/logger';
import { anonymousBlocked, noteAnonymousMiss } from '@/server/auth/anonymous-token-limiter';
import { signInClientIp } from '@/server/auth/sign-in-guard';

export const dynamic = 'force-dynamic';

const Body = z.object({
  exchange_code: z.string().min(1),
  // Optional label for the web pairing dialog ("Pixel 9 is signed in"). Typed
  // loosely on purpose: a bad value is ignored, never a reason to refuse.
  device_name: z.unknown().optional(),
});

/**
 * POST /api/mobile/exchange — public, but gated by the one-time exchange
 * code itself. Trades an exchange code for a fresh mobile bearer + refresh
 * token pair.
 */
export async function POST(req: Request): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  // Anonymous route: its own, much larger miss budget (a flood of guessed codes
  // is refused with 429, but a shared proxy address is not locked out).
  const clientIp = await signInClientIp(req);

  // E2E login bypass (env-gated, off in production): real-server mobile
  // Maestro flows can't drive the browser handoff, so they post a fixed code
  // that resolves to a seeded user. Falls through to the normal path for any
  // other code, so the gate never weakens real exchange-code validation.
  // `pairCode` is set only for a real (consumed) code, so the web pairing
  // dialog can follow what happened to it.
  const code = parsed.data.exchange_code;
  let userId: number | null;
  let pairCode: string | null = null;
  if (isE2eLoginBypassEnabled() && code === e2eBypassCode()) {
    userId = await resolveE2eBypassUserId();
  } else {
    userId = await consumeExchangeCode(code);
    if (userId !== null) {
      pairCode = code;
      // Opportunistic GC, only on a real exchange: an unknown code never
      // costs a write.
      await pruneExpiredExchangeCodes();
    }
  }

  if (userId === null) {
    // Miss path only: a valid code always gets through, even while someone
    // else on a shared address is over the miss budget.
    const blocked = anonymousBlocked(clientIp, code);
    if (blocked !== null) return blocked as NextResponse;
    noteAnonymousMiss(clientIp, code);
    return NextResponse.json({ error: 'invalid_or_expired_code' }, { status: 401 });
  }
  const device = derivePairDevice(parsed.data.device_name, req.headers.get('user-agent'));
  const fail = (reason: PairFailureReason, status: number, message: string): NextResponse => {
    if (pairCode !== null) recordPairFailed(pairCode, userId, device, reason);
    return NextResponse.json({ error: reason, message }, { status });
  };

  // The code was valid (it is burned now), so the holder may learn why it did
  // not sign them in. A disabled / deleted user gets no token; nor does one who
  // must change a temporary password, whose token the proxy would 403 forever.
  const user = await getUser(userId);
  if (user === null || user.disabled) {
    return fail(
      'account_disabled',
      403,
      'This account is disabled. Ask an admin to enable it, then sign in again.',
    );
  }
  if (user.mustChangePassword) {
    return fail(
      'must_change_password',
      403,
      'Change your temporary password in the web app first, then sign in again.',
    );
  }

  if (pairCode !== null) recordPairScanned(pairCode, userId, device);
  let issued: Awaited<ReturnType<typeof issueMobileToken>>;
  try {
    issued = await issueMobileToken(userId, { label: device });
  } catch (err) {
    logger().error({ err: (err as Error).message, userId }, 'mobile exchange: token issue failed');
    if (pairCode !== null) recordPairFailed(pairCode, userId, device, 'error');
    return NextResponse.json(
      {
        error: 'token_issue_failed',
        message: 'Sign-in failed on the server. Get a new code and try again.',
      },
      { status: 500 },
    );
  }
  if (pairCode !== null) recordPairDone(pairCode);
  return NextResponse.json({
    token: issued.token,
    refresh_token: issued.refreshToken,
    expires_at: issued.expiresAt.toISOString(),
  });
}
