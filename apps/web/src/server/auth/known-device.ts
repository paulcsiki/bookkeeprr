/**
 * Known-device tokens: proof that this browser or phone has completed a full
 * sign-in (password, plus the second factor when enabled) for a user before.
 *
 * A sign-in attempt that carries a valid token for the account it names skips
 * the per-IP and per-account lockouts and is limited by its own small
 * per-device budget instead (see sign-in-limiter.ts). So someone guessing
 * passwords, or every client sharing one proxy IP, cannot lock a returning
 * user out. The token never replaces a credential: the password (and code)
 * are still checked.
 *
 * Format: an HS256 JWT signed with its own key derived from the app signing
 * secret (see signing-secret.ts; own issuer and audience too, so no other
 * token kind can stand in for it), valid for a year, carrying the user id, a random device id, a keyed fingerprint of the
 * password hash and the user's credential epoch. A password change or reset
 * changes the hash, and "sign out everywhere" bumps the epoch, so every
 * token issued before stops matching. The device that made a self-service
 * change is handed a fresh one.
 *
 * Only a full sign-in (password plus second factor, a first-admin
 * registration, or a password change that confirmed the current password)
 * issues a FULL token, with its own per-device budget. Tokens handed to a
 * client that is merely signed in already (GET /api/auth/me, GET
 * /api/mobile/me, sign out everywhere without a known device) are
 * OPPORTUNISTIC: they carry `op: true` and all of a user's opportunistic
 * tokens share one budget (`opportunistic:<userId>`). Otherwise a stolen
 * session or Bearer token could mint a fresh install (pair code, exchange)
 * and a fresh five-guess budget per loop, past the account lockout.
 *
 * Tokens issued before per-purpose keys were introduced were signed with the
 * raw secret itself (and their fingerprint keyed with it). They still verify
 * while that secret is unchanged; the next full sign-in replaces them.
 *
 * Transport: the web gets it as an HttpOnly, SameSite=Lax cookie scoped to
 * /api/auth (Secure on HTTPS; a browser-session cookie when "keep me signed
 * in" is off); the mobile app gets it in the sign-in response
 * body, keeps it in the Keychain/Keystore and sends it back in the
 * X-Bookkeeprr-Device header.
 */

import { createHmac, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { NextResponse } from 'next/server';
import {
  appSigningSecret,
  deriveSigningKey,
  fingerprintWithKey,
  safeEqual,
} from './signing-secret';

const ISSUER = 'bookkeeprr-known-device';
const AUDIENCE = 'bookkeeprr-sign-in';
export const KNOWN_DEVICE_TTL_SECONDS = 365 * 24 * 60 * 60;
export const KNOWN_DEVICE_COOKIE = 'bookkeeprr_device';
export const KNOWN_DEVICE_HEADER = 'x-bookkeeprr-device';
/** Longest token accepted from a request (a real one is ~300 characters). */
const MAX_TOKEN_LENGTH = 2048;

/** The user fields a known-device token is bound to. */
export type KnownDeviceSubject = {
  id: number;
  passwordHash: string | null;
  credentialEpoch: number;
};

export type KnownDeviceClaim = {
  userId: number;
  deviceId: string;
  pwf: string;
  ep: number;
  /** Issued to an already signed-in client, not by a full sign-in. */
  opportunistic?: boolean;
};

/** The limiter key every opportunistic token of a user shares. */
export function opportunisticLimiterKey(userId: number): string {
  return `opportunistic:${userId}`;
}

/** True for a limiter key from opportunisticLimiterKey. */
export function isOpportunisticLimiterKey(key: string): boolean {
  return key.startsWith('opportunistic:');
}

export type KnownDeviceClaimWithKeying = KnownDeviceClaim & { legacy: boolean };

/** Fingerprint of a password hash, keyed the way the token was signed. */
function fingerprint(secret: string, passwordHash: string, legacy: boolean): string {
  if (legacy) {
    return createHmac('sha256', secret)
      .update(`known-device:${passwordHash}`)
      .digest('base64url')
      .slice(0, 22);
  }
  return fingerprintWithKey(deriveSigningKey(secret, 'known-device/fingerprint'), passwordHash);
}

export type SignKnownDeviceOptions = {
  /** A stable device id (see stableDeviceId); random when absent. */
  deviceId?: string;
  /**
   * The client is merely signed in already (no full sign-in just now): the
   * token shares the user's one opportunistic budget instead of getting its
   * own.
   */
  opportunistic?: boolean;
};

/**
 * Issue a token for a user who just completed a full sign-in (a random
 * device id, its own budget), or, with `opportunistic`, for a credential
 * that is already signed in (shared budget, see the file comment).
 */
export async function signKnownDeviceToken(
  user: KnownDeviceSubject,
  opts: SignKnownDeviceOptions = {},
): Promise<string> {
  const secret = await appSigningSecret();
  return new SignJWT({
    uid: user.id,
    did: opts.deviceId ?? randomBytes(16).toString('base64url'),
    pwf: fingerprint(secret, user.passwordHash ?? '', false),
    ep: user.credentialEpoch,
    ...(opts.opportunistic === true ? { op: true } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${KNOWN_DEVICE_TTL_SECONDS}s`)
    .sign(deriveSigningKey(secret, 'known-device'));
}

/** The token's claim, or null when it is forged, expired or of another kind. */
export async function verifyKnownDeviceToken(
  token: string,
): Promise<KnownDeviceClaimWithKeying | null> {
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
  const secret = await appSigningSecret();
  const keys: Array<[Uint8Array, boolean]> = [
    [deriveSigningKey(secret, 'known-device'), false],
    [new TextEncoder().encode(secret), true],
  ];
  for (const [key, legacy] of keys) {
    try {
      const { payload } = await jwtVerify(token, key, { issuer: ISSUER, audience: AUDIENCE });
      const { uid, did, pwf, ep, op } = payload as Record<string, unknown>;
      if (
        typeof uid !== 'number' ||
        typeof did !== 'string' ||
        did.length === 0 ||
        typeof pwf !== 'string' ||
        typeof ep !== 'number'
      ) {
        return null;
      }
      return { userId: uid, deviceId: did, pwf, ep, opportunistic: op === true, legacy };
    } catch {
      // Try the next key.
    }
  }
  return null;
}

/** True while the user still has the password and epoch the token was issued under. */
export async function knownDeviceMatchesUser(
  claim: KnownDeviceClaim & { legacy?: boolean },
  user: KnownDeviceSubject,
): Promise<boolean> {
  if (claim.userId !== user.id || user.passwordHash === null) return false;
  if (claim.ep !== user.credentialEpoch) return false;
  const expected = fingerprint(await appSigningSecret(), user.passwordHash, claim.legacy === true);
  return safeEqual(claim.pwf, expected);
}

/**
 * A device id derived from an existing credential, for tokens handed to
 * clients that signed in before known devices existed (see
 * webKnownDeviceIfMissing / mobileKnownDeviceIfMissing). Deterministic: the
 * same credential always gets the same id, so calling the issuing route
 * again (say, with a stolen session) never mints a fresh failure budget.
 */
export async function stableDeviceId(label: string): Promise<string> {
  const secret = await appSigningSecret();
  return fingerprintWithKey(deriveSigningKey(secret, 'known-device/device-id'), label);
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (header === null) return null;
  for (const part of header.split(';')) {
    const p = part.trim();
    if (p.startsWith(`${name}=`)) return p.slice(name.length + 1);
  }
  return null;
}

/** The token a request carries: the mobile header first, then the web cookie. */
export function readKnownDeviceToken(req: Request): string | null {
  const header = req.headers.get(KNOWN_DEVICE_HEADER)?.trim();
  if (header) return header;
  const cookie = readCookie(req, KNOWN_DEVICE_COOKIE)?.trim();
  return cookie ? cookie : null;
}

/**
 * The limiter's device key for this request, or null when it carries no
 * token, or one that is forged, expired, revoked or issued to another user.
 * An invalid token is simply ignored: the attempt is limited like any other.
 * Every opportunistic token of a user maps to the same key.
 */
export async function knownDeviceFor(
  req: Request,
  user: KnownDeviceSubject | null,
): Promise<string | null> {
  if (user === null) return null;
  const token = readKnownDeviceToken(req);
  if (token === null) return null;
  const claim = await verifyKnownDeviceToken(token);
  if (claim === null || !(await knownDeviceMatchesUser(claim, user))) return null;
  if (claim.opportunistic === true) return opportunisticLimiterKey(claim.userId);
  return `${claim.userId}:${claim.deviceId}`;
}

/** True when the request carries a valid FULL (not opportunistic) token for `user`. */
export async function hasFullKnownDevice(
  req: Request,
  user: KnownDeviceSubject | null,
): Promise<boolean> {
  const key = await knownDeviceFor(req, user);
  return key !== null && !isOpportunisticLimiterKey(key);
}

function isSecureRequest(req: Request): boolean {
  return req.url.startsWith('https://') || req.headers.get('x-forwarded-proto') === 'https';
}

export type RememberWebDeviceOptions = {
  /**
   * "Keep me signed in" as chosen for this sign-in (default true). False
   * makes the cookie a browser-session cookie (no Max-Age): a browser the
   * user asked not to be remembered on does not keep a year-long cookie.
   */
  remember?: boolean;
  /** Issue an opportunistic token (see SignKnownDeviceOptions). */
  opportunistic?: boolean;
};

/**
 * Set the web cookie (HttpOnly, SameSite=Lax, scoped to /api/auth, Secure on
 * HTTPS). Persistent for a year, or a browser-session cookie when the user
 * chose not to be remembered.
 */
export function setKnownDeviceCookie(
  res: NextResponse,
  token: string,
  req: Request,
  opts: RememberWebDeviceOptions = {},
): void {
  const parts = [`${KNOWN_DEVICE_COOKIE}=${token}`, 'Path=/api/auth'];
  if (opts.remember ?? true) parts.push(`Max-Age=${KNOWN_DEVICE_TTL_SECONDS}`);
  parts.push('HttpOnly', 'SameSite=Lax');
  if (isSecureRequest(req)) parts.push('Secure');
  res.headers.append('set-cookie', parts.join('; '));
}

/**
 * Issue a token and set it as the web cookie on `res`. No-op for an account
 * without a local password (it never signs in with one).
 */
export async function rememberWebDevice(
  res: NextResponse,
  user: KnownDeviceSubject | null,
  req: Request,
  opts: RememberWebDeviceOptions = {},
): Promise<void> {
  if (user === null || user.passwordHash === null) return;
  const token = await signKnownDeviceToken(user, { opportunistic: opts.opportunistic === true });
  setKnownDeviceCookie(res, token, req, opts);
}

/**
 * Opportunistic web issuance: a browser that is signed in with a session
 * cookie but carries no valid known-device cookie for this user (it signed
 * in before known devices existed, or the cookie was lost) gets one, with
 * the session's "keep me signed in" choice. Called from GET /api/auth/me,
 * which the app shell loads on every page, so returning users are covered
 * without signing in again. A request that already has a valid cookie costs
 * one HMAC check and signs nothing. The token is opportunistic: it shares
 * the user's one opportunistic budget, so a stolen session gains no fresh
 * guesses from it.
 */
export async function webKnownDeviceIfMissing(
  res: NextResponse,
  req: Request,
  user: KnownDeviceSubject | null,
  session: { token: string; userId: number; remember: boolean },
): Promise<void> {
  if (user === null || user.passwordHash === null || session.userId !== user.id) return;
  if ((await knownDeviceFor(req, user)) !== null) return;
  const token = await signKnownDeviceToken(user, {
    deviceId: await stableDeviceId(`web-session:${session.token}`),
    opportunistic: true,
  });
  setKnownDeviceCookie(res, token, req, { remember: session.remember });
}

/**
 * Opportunistic mobile issuance: the token to hand an app that is signed in
 * with a Bearer token but sent no valid X-Bookkeeprr-Device header (it
 * signed in before known devices existed), or null when it has one or the
 * account has no local password. The device id is derived from the app
 * install (`installId`, see mobileInstallId), which survives refresh-token
 * rotation. The token is opportunistic: every such token of a user shares
 * one budget, so minting installs (pair code, exchange) buys no fresh
 * guesses. An install that did a full sign-in already holds a full token
 * with its own budget and gets nothing here.
 *
 * Tokens handed out before were keyed per user (one device for every
 * install); an app still sending one of those gets a replacement.
 */
export async function mobileKnownDeviceIfMissing(
  req: Request,
  user: KnownDeviceSubject,
  installId: string,
): Promise<string | null> {
  if (user.passwordHash === null) return null;
  const current = await knownDeviceFor(req, user);
  const sharedPerUser = `${user.id}:${await stableDeviceId(`mobile:${user.id}`)}`;
  if (current !== null && current !== sharedPerUser) return null;
  return signKnownDeviceToken(user, {
    deviceId: await stableDeviceId(`mobile-install:${installId}`),
    opportunistic: true,
  });
}
