/**
 * Every signed token (TOTP challenge, mobile forced-password-change,
 * known-device, OIDC state cookie, EPUB resource token) is keyed from one
 * app signing secret: BOOKKEEPRR_SESSION_SECRET when it is set (and long
 * enough), else a random per-install secret stored in settings. Each token
 * kind gets its own derived key, so one kind never stands in for another.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import { TOTP, Secret } from 'otpauth';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { settings } from '@/server/db/schema';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { generateSecret, encryptSecret } from '@/server/auth/totp';
import { signChallengeToken, verifyChallengeToken } from '@/server/auth/totp-challenge';
import {
  signPasswordChangeToken,
  verifyPasswordChangeToken,
} from '@/server/auth/password-change-token';
import {
  knownDeviceFor,
  signKnownDeviceToken,
  verifyKnownDeviceToken,
} from '@/server/auth/known-device';
import { appSigningSecret, signingKey } from '@/server/auth/signing-secret';
import { POST as webLogin } from '@/app/api/auth/login/route';
import { POST as webLoginTotp } from '@/app/api/auth/login/totp/route';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';
import { POST as mobileChangePassword } from '@/app/api/mobile/auth/change-password/route';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';
const ENV_SECRET = 'an-operator-chosen-secret-of-at-least-32-chars';

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
  vi.restoreAllMocks();
});

function req(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function storedSetting(key: string): Promise<unknown> {
  const rows = await getDb().select().from(settings).where(eq(settings.key, key));
  return rows[0] ? JSON.parse(rows[0].valueJson) : undefined;
}

async function totpUser(username: string) {
  const user = await insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: false,
  });
  const secret = generateSecret();
  await updateUser(user.id, {
    totpSecretEncrypted: encryptSecret(secret),
    totpEnabledAt: new Date(),
  });
  return { user, secret };
}

function currentCode(secret: string): string {
  return new TOTP({
    secret: Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  }).generate();
}

describe('default install (no BOOKKEEPRR_SESSION_SECRET)', () => {
  it('completes a TOTP sign-in end to end', async () => {
    const { secret } = await totpUser('alice');
    const first = await webLogin(req('/api/auth/login', { username: 'alice', password: PASSWORD }));
    expect(first.status).toBe(200);
    const { challengeToken } = (await first.json()) as { challengeToken: string };
    expect(typeof challengeToken).toBe('string');

    const second = await webLoginTotp(
      req('/api/auth/login/totp', { challengeToken, code: currentCode(secret) }),
    );
    expect(second.status).toBe(200);
    expect(second.headers.get('set-cookie')).toContain('bookkeeprr_session=');
  });

  it('completes the mobile forced password change', async () => {
    await insertUser({
      username: 'temp',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user',
      mustChangePassword: true,
    });
    const login = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'temp', password: PASSWORD }),
    );
    expect(login.status).toBe(200);
    const { changeToken } = (await login.json()) as { changeToken: string };
    expect(typeof changeToken).toBe('string');

    const change = await mobileChangePassword(
      req('/api/mobile/auth/change-password', {
        changeToken,
        newPassword: 'a-brand-new-password-1',
      }),
    );
    expect(change.status).toBe(200);
  });

  it('generates one per-install secret, stores it and reuses it', async () => {
    const a = await appSigningSecret();
    const b = await appSigningSecret();
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(await storedSetting('app-signing-secret')).toEqual({ secret: a });
  });

  it('adopts an existing known-device secret so known-device tokens keep validating', async () => {
    const legacy = 'legacy-generated-known-device-secret-xyz';
    await getDb()
      .insert(settings)
      .values({ key: 'known-device-secret', valueJson: JSON.stringify({ secret: legacy }) });
    expect(await appSigningSecret()).toBe(legacy);
  });
});

describe('BOOKKEEPRR_SESSION_SECRET set', () => {
  it('is used instead of a generated secret', async () => {
    process.env.BOOKKEEPRR_SESSION_SECRET = ENV_SECRET;
    expect(await appSigningSecret()).toBe(ENV_SECRET);
    expect(await storedSetting('app-signing-secret')).toBeUndefined();

    const token = await signChallengeToken({ id: 1, passwordHash: 'h', credentialEpoch: 0 });
    expect(await verifyChallengeToken(token)).not.toBeNull();
    // Rotating the env var invalidates what the old one signed.
    process.env.BOOKKEEPRR_SESSION_SECRET = `${ENV_SECRET}-rotated`;
    expect(await verifyChallengeToken(token)).toBeNull();
  });

  it('is ignored with a warning when shorter than 32 characters', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.BOOKKEEPRR_SESSION_SECRET = 'too-short';
    const secret = await appSigningSecret();
    expect(secret).not.toBe('too-short');
    expect(await storedSetting('app-signing-secret')).toEqual({ secret });
    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('too-short');
  });

  it('keeps validating known-device tokens signed with the raw secret before the change', async () => {
    process.env.BOOKKEEPRR_SESSION_SECRET = ENV_SECRET;
    const user = await insertUser({
      username: 'bob',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user',
      mustChangePassword: false,
    });
    const { createHmac } = await import('node:crypto');
    const pwf = createHmac('sha256', ENV_SECRET)
      .update(`known-device:${user.passwordHash}`)
      .digest('base64url')
      .slice(0, 22);
    const legacy = await new SignJWT({ uid: user.id, did: 'old-device', pwf, ep: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('bookkeeprr-known-device')
      .setAudience('bookkeeprr-sign-in')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(ENV_SECRET));
    const r = new Request('http://localhost/api/auth/login', {
      headers: { 'x-bookkeeprr-device': legacy },
    });
    expect(await knownDeviceFor(r, (await getUser(user.id))!)).toBe(`${user.id}:old-device`);
  });
});

describe('per-purpose keys', () => {
  it('derives a different key per purpose, none equal to the raw secret', async () => {
    const raw = new TextEncoder().encode(await appSigningSecret());
    const a = Buffer.from(await signingKey('totp-challenge'));
    const b = Buffer.from(await signingKey('password-change'));
    expect(a.equals(b)).toBe(false);
    expect(a.equals(Buffer.from(raw))).toBe(false);
  });

  it('rejects a token of one purpose presented as another', async () => {
    const subject = { id: 5, passwordHash: 'hash', credentialEpoch: 0 };
    const challenge = await signChallengeToken(subject);
    const change = await signPasswordChangeToken(5, 'hash');
    const device = await signKnownDeviceToken(subject);
    expect(await verifyPasswordChangeToken(challenge)).toBeNull();
    expect(await verifyKnownDeviceToken(challenge)).toBeNull();
    expect(await verifyChallengeToken(change)).toBeNull();
    expect(await verifyKnownDeviceToken(change)).toBeNull();
    expect(await verifyChallengeToken(device)).toBeNull();
    expect(await verifyPasswordChangeToken(device)).toBeNull();
  });

  it('rejects a token re-signed under another purpose key with the right issuer', async () => {
    // Same claims and issuer/audience as a real challenge, but signed with
    // the password-change key: the challenge key must not accept it.
    const forged = await new SignJWT({ userId: 5, pwf: 'x', ep: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('bookkeeprr-totp-challenge')
      .setAudience('bookkeeprr-login')
      .setExpirationTime('5m')
      .sign(await signingKey('password-change'));
    expect(await verifyChallengeToken(forged)).toBeNull();
  });
});
