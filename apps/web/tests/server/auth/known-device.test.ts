/**
 * Known-device tokens: signed, user-bound, revoked by a password change and
 * by the credential epoch; forged, expired and other users' tokens rejected.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import {
  KNOWN_DEVICE_COOKIE,
  KNOWN_DEVICE_HEADER,
  knownDeviceFor,
  knownDeviceMatchesUser,
  readKnownDeviceToken,
  signKnownDeviceToken,
  verifyKnownDeviceToken,
} from '@/server/auth/known-device';

const SECRET = 'test-session-secret-at-least-32-chars-long';
const alice = { id: 1, passwordHash: 'hash-a', credentialEpoch: 0 };

beforeEach(() => {
  process.env.BOOKKEEPRR_SESSION_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

function reqWith(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/auth/login', { method: 'POST', headers });
}

describe('known-device tokens', () => {
  it('round-trips and matches the user it was issued to', async () => {
    const claim = await verifyKnownDeviceToken(await signKnownDeviceToken(alice));
    expect(claim).not.toBeNull();
    expect(claim!.userId).toBe(1);
    expect(await knownDeviceMatchesUser(claim!, alice)).toBe(true);
  });

  it('is rejected for another user, after a password change or an epoch bump', async () => {
    const claim = (await verifyKnownDeviceToken(await signKnownDeviceToken(alice)))!;
    expect(await knownDeviceMatchesUser(claim, { ...alice, id: 2 })).toBe(false);
    expect(await knownDeviceMatchesUser(claim, { ...alice, passwordHash: 'hash-b' })).toBe(false);
    expect(await knownDeviceMatchesUser(claim, { ...alice, credentialEpoch: 1 })).toBe(false);
    expect(await knownDeviceMatchesUser(claim, { ...alice, passwordHash: null })).toBe(false);
  });

  it('rejects a forged token (other secret, tampered payload, other kind)', async () => {
    const token = await signKnownDeviceToken(alice);
    const [h, p, sig] = token.split('.');
    const payload = JSON.parse(Buffer.from(p!, 'base64url').toString());
    const tampered = `${h}.${Buffer.from(JSON.stringify({ ...payload, uid: 2 })).toString('base64url')}.${sig}`;
    expect(await verifyKnownDeviceToken(tampered)).toBeNull();

    process.env.BOOKKEEPRR_SESSION_SECRET = 'some-other-secret-at-least-32-chars-long';
    expect(await verifyKnownDeviceToken(token)).toBeNull();
    process.env.BOOKKEEPRR_SESSION_SECRET = SECRET;

    const otherKind = await new SignJWT({ ...payload })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('bookkeeprr-totp-challenge')
      .setAudience('bookkeeprr-login')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifyKnownDeviceToken(otherKind)).toBeNull();
    expect(await verifyKnownDeviceToken('not.a.jwt')).toBeNull();
    expect(await verifyKnownDeviceToken('x'.repeat(5000))).toBeNull();
  });

  it('rejects an expired token', async () => {
    const payload = JSON.parse(
      Buffer.from((await signKnownDeviceToken(alice)).split('.')[1]!, 'base64url').toString(),
    );
    const now = Math.floor(Date.now() / 1000);
    const expired = await new SignJWT({
      uid: payload.uid,
      did: payload.did,
      pwf: payload.pwf,
      ep: 0,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('bookkeeprr-known-device')
      .setAudience('bookkeeprr-sign-in')
      .setIssuedAt(now - 400 * 86400)
      .setExpirationTime(now - 60)
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifyKnownDeviceToken(expired)).toBeNull();
  });

  it('reads the mobile header first, then the web cookie', async () => {
    expect(readKnownDeviceToken(reqWith({}))).toBeNull();
    expect(readKnownDeviceToken(reqWith({ cookie: `a=b; ${KNOWN_DEVICE_COOKIE}=c1` }))).toBe('c1');
    expect(
      readKnownDeviceToken(
        reqWith({ cookie: `${KNOWN_DEVICE_COOKIE}=c1`, [KNOWN_DEVICE_HEADER]: 'h1' }),
      ),
    ).toBe('h1');
  });

  it('knownDeviceFor: a device key only for a valid token of that user', async () => {
    const token = await signKnownDeviceToken(alice);
    const key = await knownDeviceFor(reqWith({ [KNOWN_DEVICE_HEADER]: token }), alice);
    expect(key).toMatch(/^1:/);
    expect(
      await knownDeviceFor(reqWith({ [KNOWN_DEVICE_HEADER]: token }), { ...alice, id: 2 }),
    ).toBeNull();
    expect(await knownDeviceFor(reqWith({ [KNOWN_DEVICE_HEADER]: token }), null)).toBeNull();
    expect(await knownDeviceFor(reqWith({ [KNOWN_DEVICE_HEADER]: 'garbage' }), alice)).toBeNull();
    // Two sign-ins on two devices are two separate budgets.
    const other = await signKnownDeviceToken(alice);
    expect(await knownDeviceFor(reqWith({ [KNOWN_DEVICE_HEADER]: other }), alice)).not.toBe(key);
  });
});
