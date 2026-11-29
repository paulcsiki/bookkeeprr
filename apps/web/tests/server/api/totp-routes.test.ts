import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser, getUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { encryptSecret, generateRecoveryCodes, hashRecoveryCode } from '@/server/auth/totp';
import { POST as setup } from '@/app/api/auth/me/totp/setup/route';
import { POST as enable } from '@/app/api/auth/me/totp/enable/route';
import { DELETE as disable } from '@/app/api/auth/me/totp/route';
import { POST as regenerate } from '@/app/api/auth/me/totp/recovery-codes/regenerate/route';
import { expectShape } from '../../helpers/assert-spec';
import { generateApiKey } from '@/server/db/api-keys';
import { issueMobileToken } from '@/server/mobile/tokens';
import { runAsAgent } from '@/server/mcp/agent-context';
import { MessageResponse } from '@/server/openapi/schemas/common';
import {
  AuthOkResponse,
  RecoveryCodesResponse,
  TotpSetupResponse,
} from '@/server/openapi/schemas/auth';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars';
});
afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

async function makeUserWithSession(
  username = 'alice',
  password = 'hunter22-correct',
): Promise<{ userId: number; cookie: string; passwordHash: string }> {
  const passwordHash = await hashPassword(password);
  const user = await insertUser({
    username,
    passwordHash,
    role: 'user',
    mustChangePassword: false,
  });
  const session = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  return { userId: user.id, cookie: `bookkeeprr_session=${session.token}`, passwordHash };
}

function withCookiesShim(req: Request, cookie: string | null): Request {
  const cookieMap: Record<string, string> = {};
  if (cookie !== null) {
    for (const part of cookie.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k) cookieMap[k.trim()] = rest.join('=');
    }
  }
  Object.defineProperty(req, 'cookies', {
    value: { get: (name: string) => (cookieMap[name] ? { value: cookieMap[name] } : undefined) },
    configurable: true,
  });
  return req;
}

function jsonReq(
  url: string,
  method: string,
  cookie: string | null,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...extraHeaders };
  if (cookie !== null) headers.cookie = cookie;
  return withCookiesShim(
    new Request(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    cookie,
  ) as Request;
}

// ─── /setup ───────────────────────────────────────────────────────────────────

describe('POST /api/auth/me/totp/setup', () => {
  it('returns secret + otpauthUri + qrCodeDataUrl + recoveryCodes for authed user', async () => {
    const { cookie } = await makeUserWithSession();
    const res = await setup(
      jsonReq('http://localhost/api/auth/me/totp/setup', 'POST', cookie) as Parameters<
        typeof setup
      >[0],
    );
    expect(res.status).toBe(200);
    await expectShape(TotpSetupResponse, res, 'POST /api/auth/me/totp/setup');
    const body = (await res.json()) as Record<string, unknown>;
    expect(typeof body.secret).toBe('string');
    expect(typeof body.otpauthUri).toBe('string');
    expect((body.otpauthUri as string).startsWith('otpauth://totp/')).toBe(true);
    expect(typeof body.qrCodeDataUrl).toBe('string');
    expect((body.qrCodeDataUrl as string).startsWith('data:image/png;base64,')).toBe(true);
    expect(Array.isArray(body.recoveryCodes)).toBe(true);
    expect((body.recoveryCodes as string[]).length).toBe(10);
  });

  it('returns 401 for unauthenticated requests', async () => {
    const res = await setup(
      jsonReq('http://localhost/api/auth/me/totp/setup', 'POST', null) as Parameters<
        typeof setup
      >[0],
    );
    expect(res.status).toBe(401);
  });
});

// ─── /enable ──────────────────────────────────────────────────────────────────

const SECRET = 'JBSWY3DPEHPK3PXP';

function currentCode(secret = SECRET): string {
  return new TOTP({
    secret: Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  }).generate();
}

function enableBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    secret: SECRET,
    code: currentCode(),
    recoveryCodes: generateRecoveryCodes(),
    currentPassword: 'hunter22-correct',
    ...overrides,
  };
}

async function callEnable(
  cookie: string | null,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  return enable(
    jsonReq(
      'http://localhost/api/auth/me/totp/enable',
      'POST',
      cookie,
      body,
      extraHeaders,
    ) as Parameters<typeof enable>[0],
  );
}

describe('POST /api/auth/me/totp/enable', () => {
  it('enables TOTP when a valid code and the current password are provided', async () => {
    const { userId, cookie } = await makeUserWithSession();
    const res = await callEnable(cookie, enableBody());
    expect(res.status).toBe(200);
    await expectShape(AuthOkResponse, res, 'POST /api/auth/me/totp/enable');
    expect((await res.json()) as unknown).toMatchObject({ ok: true });

    const user = await getUser(userId);
    expect(user?.totpEnabledAt).not.toBeNull();
    expect(user?.totpSecretEncrypted).not.toBeNull();
    expect(user?.totpRecoveryCodesHashed).not.toBeNull();
  });

  it('enables TOTP from the mobile app (Bearer token of the user)', async () => {
    const { userId } = await makeUserWithSession();
    const { token } = await issueMobileToken(userId);
    const res = await callEnable(null, enableBody(), { authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect((await getUser(userId))?.totpEnabledAt).not.toBeNull();
  });

  it('400 without the current password, nothing is persisted', async () => {
    const { userId, cookie } = await makeUserWithSession();
    const { currentPassword: _omit, ...noPassword } = enableBody();
    const res = await callEnable(cookie, noPassword);
    expect(res.status).toBe(400);
    await expectShape(MessageResponse, res, 'POST /api/auth/me/totp/enable 400');
    expect((await getUser(userId))?.totpEnabledAt).toBeNull();
  });

  it('403 for a wrong current password, then 429 once the budget is used up', async () => {
    const { userId, cookie } = await makeUserWithSession();
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      const res = await callEnable(cookie, enableBody({ currentPassword: `wrong-${i}` }));
      statuses.push(res.status);
      if (i === 0) {
        await expectShape(MessageResponse, res, 'POST /api/auth/me/totp/enable 403');
      }
    }
    expect(statuses[0]).toBe(403);
    expect(statuses.at(-1)).toBe(429);
    const right = await callEnable(cookie, enableBody());
    expect(right.status).toBe(429);
    await expectShape(MessageResponse, right, 'POST /api/auth/me/totp/enable 429');
    expect(right.headers.get('retry-after')).not.toBeNull();
    expect((await getUser(userId))?.totpEnabledAt).toBeNull();
  }, 30_000);

  it('409 when 2FA is already on: the secret and recovery codes are not replaced', async () => {
    const { userId, cookie } = await makeUserWithSession();
    expect((await callEnable(cookie, enableBody())).status).toBe(200);
    const before = await getUser(userId);
    const other = 'KRUGS4ZANFZSAYJA';
    const res = await callEnable(cookie, enableBody({ secret: other, code: currentCode(other) }));
    expect(res.status).toBe(409);
    await expectShape(MessageResponse, res, 'POST /api/auth/me/totp/enable 409');
    const after = await getUser(userId);
    expect(after?.totpSecretEncrypted).toBe(before?.totpSecretEncrypted);
    expect(after?.totpRecoveryCodesHashed).toBe(before?.totpRecoveryCodesHashed);
  });

  it('403 for a personal API key, even with the right password', async () => {
    const { userId } = await makeUserWithSession();
    const key = await generateApiKey(userId, 'script');
    const res = await callEnable(null, enableBody(), {
      authorization: `Bearer ${key.plaintext}`,
    });
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'POST /api/auth/me/totp/enable 403 (API key)');
    expect((await getUser(userId))?.totpEnabledAt).toBeNull();
  });

  it('403 for an AI agent acting as the user', async () => {
    const { userId, cookie } = await makeUserWithSession();
    const res = await runAsAgent(
      {
        userId,
        role: 'user',
        username: 'alice',
        grantId: 1,
        access: 'full',
        clientName: 'Test Agent',
        publicOrigin: 'http://localhost',
      },
      () => callEnable(cookie, enableBody()),
    );
    expect(res.status).toBe(403);
    expect((await getUser(userId))?.totpEnabledAt).toBeNull();
  });

  it('returns 422 for an invalid code', async () => {
    const { cookie } = await makeUserWithSession();
    const res = await callEnable(cookie, enableBody({ code: '000000' }));
    expect(res.status).toBe(422);
  });

  it('returns 401 for unauthenticated requests', async () => {
    const res = await callEnable(null, enableBody());
    expect(res.status).toBe(401);
  });
});

describe('2FA changes refuse personal API keys and agents', () => {
  async function enableTotp(userId: number): Promise<void> {
    const { updateUser } = await import('@/server/db/users');
    await updateUser(userId, {
      totpSecretEncrypted: encryptSecret(SECRET),
      totpEnabledAt: new Date(),
      totpRecoveryCodesHashed: JSON.stringify(generateRecoveryCodes().map(hashRecoveryCode)),
    });
  }

  it('setup, disable and regenerate answer 403 to a personal API key', async () => {
    const { userId } = await makeUserWithSession();
    const key = await generateApiKey(userId, 'script');
    const auth = { authorization: `Bearer ${key.plaintext}` };
    const s = await setup(
      jsonReq('http://localhost/api/auth/me/totp/setup', 'POST', null, {}, auth) as Parameters<
        typeof setup
      >[0],
    );
    expect(s.status).toBe(403);
    await enableTotp(userId);
    const d = await disable(
      jsonReq(
        'http://localhost/api/auth/me/totp',
        'DELETE',
        null,
        { password: 'hunter22-correct' },
        auth,
      ) as Parameters<typeof disable>[0],
    );
    expect(d.status).toBe(403);
    const r = await regenerate(
      jsonReq(
        'http://localhost/api/auth/me/totp/recovery-codes/regenerate',
        'POST',
        null,
        { password: 'hunter22-correct' },
        auth,
      ) as Parameters<typeof regenerate>[0],
    );
    expect(r.status).toBe(403);
    expect((await getUser(userId))?.totpEnabledAt).not.toBeNull();
  });

  it('setup answers 409 while 2FA is already on', async () => {
    const { userId, cookie } = await makeUserWithSession();
    await enableTotp(userId);
    const res = await setup(
      jsonReq('http://localhost/api/auth/me/totp/setup', 'POST', cookie) as Parameters<
        typeof setup
      >[0],
    );
    expect(res.status).toBe(409);
    await expectShape(MessageResponse, res, 'POST /api/auth/me/totp/setup 409');
  });
});

// ─── DELETE /totp ─────────────────────────────────────────────────────────────

describe('DELETE /api/auth/me/totp', () => {
  async function enableTotp(userId: number): Promise<void> {
    const secret = 'JBSWY3DPEHPK3PXP';
    const hashed = generateRecoveryCodes().map(hashRecoveryCode);
    const { updateUser } = await import('@/server/db/users');
    await updateUser(userId, {
      totpSecretEncrypted: encryptSecret(secret),
      totpEnabledAt: new Date(),
      totpRecoveryCodesHashed: JSON.stringify(hashed),
    });
  }

  it('disables TOTP when correct password is provided', async () => {
    const { userId, cookie } = await makeUserWithSession('bob', 'hunter22-correct');
    await enableTotp(userId);

    const res = await disable(
      jsonReq('http://localhost/api/auth/me/totp', 'DELETE', cookie, {
        password: 'hunter22-correct',
      }) as Parameters<typeof disable>[0],
    );
    expect(res.status).toBe(200);
    await expectShape(AuthOkResponse, res, 'DELETE /api/auth/me/totp');

    const user = await getUser(userId);
    expect(user?.totpEnabledAt).toBeNull();
    expect(user?.totpSecretEncrypted).toBeNull();
    expect(user?.totpRecoveryCodesHashed).toBeNull();
  });

  it('returns 403 when wrong password is provided', async () => {
    const { userId, cookie } = await makeUserWithSession('carol', 'correct-password');
    await enableTotp(userId);

    const res = await disable(
      jsonReq('http://localhost/api/auth/me/totp', 'DELETE', cookie, {
        password: 'wrong-password',
      }) as Parameters<typeof disable>[0],
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toBe('Incorrect password.');
  });

  it('returns 401 for unauthenticated requests', async () => {
    const res = await disable(
      jsonReq('http://localhost/api/auth/me/totp', 'DELETE', null, {
        password: 'anything',
      }) as Parameters<typeof disable>[0],
    );
    expect(res.status).toBe(401);
  });
});

// ─── /recovery-codes/regenerate ───────────────────────────────────────────────

describe('POST /api/auth/me/totp/recovery-codes/regenerate', () => {
  async function enableTotp(userId: number): Promise<void> {
    const secret = 'JBSWY3DPEHPK3PXP';
    const hashed = generateRecoveryCodes().map(hashRecoveryCode);
    const { updateUser } = await import('@/server/db/users');
    await updateUser(userId, {
      totpSecretEncrypted: encryptSecret(secret),
      totpEnabledAt: new Date(),
      totpRecoveryCodesHashed: JSON.stringify(hashed),
    });
  }

  it('returns 10 new recovery codes with correct password', async () => {
    const { userId, cookie } = await makeUserWithSession('dave', 'hunter22-correct');
    await enableTotp(userId);

    const res = await regenerate(
      jsonReq('http://localhost/api/auth/me/totp/recovery-codes/regenerate', 'POST', cookie, {
        password: 'hunter22-correct',
      }) as Parameters<typeof regenerate>[0],
    );
    expect(res.status).toBe(200);
    await expectShape(
      RecoveryCodesResponse,
      res,
      'POST /api/auth/me/totp/recovery-codes/regenerate',
    );
    const body = (await res.json()) as { recoveryCodes: string[] };
    expect(body.recoveryCodes.length).toBe(10);
  });

  it('returns 403 for wrong password', async () => {
    const { userId, cookie } = await makeUserWithSession('eve', 'correct-password');
    await enableTotp(userId);

    const res = await regenerate(
      jsonReq('http://localhost/api/auth/me/totp/recovery-codes/regenerate', 'POST', cookie, {
        password: 'wrong-password',
      }) as Parameters<typeof regenerate>[0],
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toBe('Incorrect password.');
  });

  it('returns 400 when TOTP is not enabled', async () => {
    const { cookie } = await makeUserWithSession('frank', 'correct-password');

    const res = await regenerate(
      jsonReq('http://localhost/api/auth/me/totp/recovery-codes/regenerate', 'POST', cookie, {
        password: 'correct-password',
      }) as Parameters<typeof regenerate>[0],
    );
    expect(res.status).toBe(400);
  });

  it('returns 401 for unauthenticated requests', async () => {
    const res = await regenerate(
      jsonReq('http://localhost/api/auth/me/totp/recovery-codes/regenerate', 'POST', null, {
        password: 'anything',
      }) as Parameters<typeof regenerate>[0],
    );
    expect(res.status).toBe(401);
  });
});

// ─── current-password checks are rate limited ─────────────────────────────────

describe('TOTP password confirmations are throttled like sign-in', () => {
  async function enableTotp(userId: number): Promise<void> {
    const hashed = generateRecoveryCodes().map(hashRecoveryCode);
    const { updateUser } = await import('@/server/db/users');
    await updateUser(userId, {
      totpSecretEncrypted: encryptSecret('JBSWY3DPEHPK3PXP'),
      totpEnabledAt: new Date(),
      totpRecoveryCodesHashed: JSON.stringify(hashed),
    });
  }

  function peerReq(url: string, method: string, cookie: string, body: unknown): Request {
    const r = jsonReq(url, method, cookie, body);
    r.headers.set('x-bookkeeprr-peer', '203.0.113.7');
    return r;
  }

  for (const [name, path, method, call] of [
    [
      'DELETE /api/auth/me/totp',
      'http://localhost/api/auth/me/totp',
      'DELETE',
      (r: Request) => disable(r as Parameters<typeof disable>[0]),
    ],
    [
      'POST /api/auth/me/totp/recovery-codes/regenerate',
      'http://localhost/api/auth/me/totp/recovery-codes/regenerate',
      'POST',
      (r: Request) => regenerate(r as Parameters<typeof regenerate>[0]),
    ],
  ] as const) {
    it(`${name}: 30 wrong passwords end in 429, even the right one is then refused`, async () => {
      const { userId, cookie } = await makeUserWithSession(`gus${method}`, 'correct-password');
      await enableTotp(userId);
      const statuses: number[] = [];
      for (let i = 0; i < 30; i++) {
        const res = await call(peerReq(path, method, cookie, { password: `wrong${i}` }));
        statuses.push(res.status);
      }
      expect(statuses.filter((s) => s === 403).length).toBeLessThanOrEqual(5);
      expect(statuses[29]).toBe(429);
      const right = await call(peerReq(path, method, cookie, { password: 'correct-password' }));
      expect(right.status).toBe(429);
      expect(right.headers.get('retry-after')).not.toBeNull();
      // Nothing changed while locked out.
      expect((await getUser(userId))?.totpEnabledAt).not.toBeNull();
    }, 30_000);
  }
});
