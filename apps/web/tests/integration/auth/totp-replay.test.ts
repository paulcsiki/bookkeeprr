/**
 * TOTP codes are single-use: once a code's 30-second step is accepted for a
 * user, that step and every earlier one are refused, on the web and mobile
 * sign-in challenge alike, and the code that turned 2FA on cannot be replayed
 * to sign in.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import {
  generateSecret,
  generateRecoveryCodes,
  encryptSecret,
  hashRecoveryCode,
  spendTotpCode,
} from '@/server/auth/totp';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as loginTotp } from '@/app/api/auth/login/totp/route';
import { POST as mobileLoginTotp } from '@/app/api/mobile/auth/login/totp/route';
import { POST as enable } from '@/app/api/auth/me/totp/enable/route';
import { DELETE as disable } from '@/app/api/auth/me/totp/route';
import { withCookiesShim } from '../../helpers/cookies-shim';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

const PASSWORD = 'hunter22-correct';
const PERIOD_MS = 30_000;

function jsonReq(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function codeAt(secret: string, timestamp: number): string {
  return new TOTP({
    secret: Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  }).generate({ timestamp });
}

async function userWithTotp(username: string): Promise<{ id: number; secret: string }> {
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
    totpRecoveryCodesHashed: JSON.stringify(generateRecoveryCodes().map(hashRecoveryCode)),
  });
  return { id: user.id, secret };
}

async function challenge(username: string): Promise<string> {
  const res = await login(
    jsonReq('http://localhost/api/auth/login', { username, password: PASSWORD }),
  );
  return ((await res.json()) as { challengeToken: string }).challengeToken;
}

describe('TOTP replay protection', () => {
  it('web: the same code cannot sign in twice', async () => {
    const { secret } = await userWithTotp('alice');
    const code = codeAt(secret, Date.now());
    const first = await loginTotp(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await challenge('alice'),
        code,
      }),
    );
    expect(first.status).toBe(200);
    const replay = await loginTotp(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await challenge('alice'),
        code,
      }),
    );
    expect(replay.status).toBe(401);
  });

  it('a reused code gets its own message and is not counted as a wrong code', async () => {
    const { secret } = await userWithTotp('frank');
    const now = Date.now();
    const code = codeAt(secret, now);
    const first = await loginTotp(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await challenge('frank'),
        code,
      }),
    );
    expect(first.status).toBe(200);
    // The phone signs in moments later with the same code: more tries than the
    // 5 wrong codes a challenge allows, none of them burns the challenge.
    const phone = await challenge('frank');
    for (let i = 0; i < 6; i++) {
      const res = await mobileLoginTotp(
        jsonReq('http://localhost/api/mobile/auth/login/totp', { challengeToken: phone, code }),
      );
      expect(res.status).toBe(401);
      expect(((await res.json()) as { message: string }).message).toBe(
        'This code was just used. Wait for the next code and try again.',
      );
    }
    const next = await mobileLoginTotp(
      jsonReq('http://localhost/api/mobile/auth/login/totp', {
        challengeToken: phone,
        code: codeAt(secret, now + PERIOD_MS),
      }),
    );
    expect(next.status).toBe(200);
  });

  it('a code used on the web cannot be replayed on mobile', async () => {
    const { secret } = await userWithTotp('bob');
    const code = codeAt(secret, Date.now());
    const web = await loginTotp(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await challenge('bob'),
        code,
      }),
    );
    expect(web.status).toBe(200);
    const mobile = await mobileLoginTotp(
      jsonReq('http://localhost/api/mobile/auth/login/totp', {
        challengeToken: await challenge('bob'),
        code,
      }),
    );
    expect(mobile.status).toBe(401);
  });

  it('mobile: an earlier step is refused once a later one was accepted', async () => {
    const { id, secret } = await userWithTotp('carol');
    const now = Date.now();
    // The next step's code is inside the +-1 window, so it is accepted first.
    const next = await mobileLoginTotp(
      jsonReq('http://localhost/api/mobile/auth/login/totp', {
        challengeToken: await challenge('carol'),
        code: codeAt(secret, now + PERIOD_MS),
      }),
    );
    expect(next.status).toBe(200);
    expect((await getUser(id))?.totpLastStep).toBe(
      TOTP.counter({ period: 30, timestamp: now }) + 1,
    );
    const older = await mobileLoginTotp(
      jsonReq('http://localhost/api/mobile/auth/login/totp', {
        challengeToken: await challenge('carol'),
        code: codeAt(secret, now),
      }),
    );
    expect(older.status).toBe(401);
  });

  it('the code that enabled 2FA cannot be replayed to sign in; disable clears the step', async () => {
    const user = await insertUser({
      username: 'dave',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user',
      mustChangePassword: false,
    });
    const session = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
    const cookie = `bookkeeprr_session=${session.token}`;
    const secret = generateSecret();
    const code = codeAt(secret, Date.now());
    const enableRes = await enable(
      withCookiesShim(
        jsonReq(
          'http://localhost/api/auth/me/totp/enable',
          { secret, code, recoveryCodes: generateRecoveryCodes(), currentPassword: PASSWORD },
          { cookie },
        ),
      ) as Parameters<typeof enable>[0],
    );
    expect(enableRes.status).toBe(200);
    expect((await getUser(user.id))?.totpLastStep).not.toBeNull();

    const replay = await loginTotp(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await challenge('dave'),
        code,
      }),
    );
    expect(replay.status).toBe(401);

    const disableReq = withCookiesShim(
      new Request('http://localhost/api/auth/me/totp', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ password: PASSWORD }),
      }),
    );
    expect((await disable(disableReq as Parameters<typeof disable>[0])).status).toBe(200);
    expect((await getUser(user.id))?.totpLastStep).toBeNull();
  });

  it('spendTotpCode accepts a step only once, even when calls race', async () => {
    const { id, secret } = await userWithTotp('erin');
    const code = codeAt(secret, Date.now());
    const { updateUserWith } = await import('@/server/db/users');
    const results = await Promise.all([
      updateUserWith(id, spendTotpCode(code)),
      updateUserWith(id, spendTotpCode(code)),
      updateUserWith(id, spendTotpCode(code)),
    ]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });
});
