import { NextResponse } from 'next/server';
import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { verifyPassword } from '@/server/auth/password';
import { getUserByUsername } from '@/server/db/users';
import {
  isOpportunisticLimiterKey,
  knownDeviceFor,
  readKnownDeviceToken,
  type KnownDeviceSubject,
} from '@/server/auth/known-device';
import {
  checkSignIn,
  formatRetryAfter,
  noteSignInFailure,
  noteSignInSuccess,
  reserveSignIn,
  type SignInKeys,
  type SignInTicket,
} from '@/server/auth/sign-in-limiter';

export type { SignInKeys, SignInTicket };
export { noteSignInFailure, noteSignInSuccess };

/**
 * The client IP the sign-in limiter keys on: the real TCP peer, or, when the
 * peer is a trusted proxy, the client address it forwarded (see
 * extractClientIp). Never taken from a client-supplied header.
 */
export async function signInClientIp(req: Request): Promise<string | null> {
  return extractClientIp(req);
}

/**
 * The limiter keys for a sign-in attempt at `username`: the client IP, plus
 * the device key when the request carries a valid known-device token for
 * that account (which lifts the account and IP lockouts, see
 * sign-in-limiter.ts). Pass `user` when it is already loaded; otherwise it
 * is looked up only if the request carries a token at all.
 */
export async function signInKeysFor(
  req: Request,
  username: string,
  user?: KnownDeviceSubject | null,
): Promise<SignInKeys> {
  const ip = await signInClientIp(req);
  if (readKnownDeviceToken(req) === null) return { username, ip };
  const subject = user !== undefined ? user : await getUserByUsername(username);
  return { username, ip, device: await knownDeviceFor(req, subject) };
}

/** The 429 every sign-in route answers while a key is locked out. */
export function tooManyAttempts(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    { message: `Too many attempts. Try again in ${formatRetryAfter(retryAfterSeconds)}.` },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
  );
}

/** A 429 response when these keys are locked out, else null. */
export function signInBlocked(keys: SignInKeys): NextResponse | null {
  const check = checkSignIn(keys);
  return check.ok ? null : tooManyAttempts(check.retryAfterSeconds);
}

/**
 * Reserve an attempt slot before any slow check (argon2), so parallel guesses
 * count against the budget. Settle the ticket exactly once: fail(), succeed()
 * or release().
 */
export function beginSignInAttempt(
  keys: SignInKeys,
): { ticket: SignInTicket; blocked?: undefined } | { blocked: NextResponse } {
  const r = reserveSignIn(keys);
  return r.ok ? { ticket: r.ticket } : { blocked: tooManyAttempts(r.retryAfterSeconds) };
}

/**
 * The limiter key a signed-in user's own credential confirms with (see
 * confirmCurrentPassword). One per user, kept apart from known-device keys
 * (`<userId>:<deviceId>`) by its prefix.
 */
export function signedInLimiterKey(userId: number): string {
  return `signed-in:${userId}`;
}

/**
 * The limiter keys for a signed-in user confirming their current password.
 * The caller has already authenticated the request as `user` (session
 * cookie, Bearer token, forward-auth): that is at least as strong a proof as
 * a known-device token, so the attempt skips the account and IP lockouts and
 * answers to a small budget of its own. A valid full known-device token keeps
 * its own per-device budget; otherwise (no token, or an opportunistic one,
 * which was itself minted from a signed-in credential) the user's signed-in
 * budget applies. A
 * stolen session therefore still gets only a handful of guesses (then
 * doubling lockouts), and failures still count against the account.
 */
export async function signedInKeysFor(
  req: Request,
  user: KnownDeviceSubject & { username: string },
): Promise<SignInKeys> {
  const keys = await signInKeysFor(req, user.username, user);
  const own = keys.device != null && !isOpportunisticLimiterKey(keys.device);
  return { ...keys, device: own ? keys.device : signedInLimiterKey(user.id) };
}

/**
 * A signed-in route asking for the user's current password (change password,
 * delete account, disable 2FA, regenerate recovery codes). Only call it for
 * a request already authenticated as `user`. Throttled like sign-in, but on
 * the signed-in budget (see signedInKeysFor), so someone guessing at the
 * sign-in form cannot lock a signed-in user out of these screens, and a
 * stolen session is not a free password-guessing oracle either. Null when
 * the password is right, else the response to send (403 wrong password, 429
 * locked out). 403, not 401: the caller is signed in; a 401 would sign the
 * client out.
 */
export async function confirmCurrentPassword(
  req: Request,
  user: { id: number; username: string; passwordHash: string; credentialEpoch: number },
  password: string,
  wrongMessage = 'Incorrect password.',
): Promise<NextResponse | null> {
  const attempt = beginSignInAttempt(await signedInKeysFor(req, user));
  if (attempt.blocked !== undefined) return attempt.blocked;
  let ok: boolean;
  try {
    ok = await verifyPassword(password, user.passwordHash);
  } catch (e) {
    attempt.ticket.release();
    throw e;
  }
  if (!ok) {
    attempt.ticket.fail();
    return NextResponse.json({ message: wrongMessage }, { status: 403 });
  }
  attempt.ticket.succeed();
  return null;
}
