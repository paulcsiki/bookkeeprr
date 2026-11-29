/**
 * Admin "Unlock sign-in": clears a locked account (and its known devices'
 * and signed-in budgets) without a restart, admin only, audit-logged.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { queryAuditEvents } from '@/server/db/audit';
import { resetSignInLimits } from '@/server/auth/sign-in-limiter';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { UserUnlockSignInResponse } from '@/server/openapi/schemas/users';
import { POST as webLogin } from '@/app/api/auth/login/route';
import { POST as unlock } from '@/app/api/users/[id]/unlock-sign-in/route';
import { generateApiKey } from '@/server/db/api-keys';
import { runAsAgent } from '@/server/mcp/agent-context';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
  resetSignInLimits();
});
afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

async function makeUser(username: string, role: 'admin' | 'user' = 'user') {
  return insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role,
    mustChangePassword: false,
  });
}

function login(username: string, password: string, ip = '203.0.113.66'): Promise<Response> {
  return webLogin(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-bookkeeprr-peer': ip },
      body: JSON.stringify({ username, password }),
    }),
  );
}

async function lockOut(username: string): Promise<void> {
  for (let i = 0; i < 5; i++) await login(username, `guess${i}`);
  expect((await login(username, PASSWORD, '198.51.100.4')).status).toBe(429);
}

async function cookieFor(userId: number): Promise<string> {
  const s = await createSession({ userId, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

function unlockReq(
  id: number | string,
  cookie: string,
): [Request, { params: Promise<{ id: string }> }] {
  return [
    new Request(`http://localhost/api/users/${id}/unlock-sign-in`, {
      method: 'POST',
      headers: { cookie },
    }),
    { params: Promise.resolve({ id: String(id) }) },
  ];
}

describe('POST /api/users/{id}/unlock-sign-in', () => {
  it('lets the owner sign in again at once and is audit-logged', async () => {
    const admin = await makeUser('root', 'admin');
    const u = await makeUser('victim');
    await lockOut('victim');

    const res = await unlock(...unlockReq(u.id, await cookieFor(admin.id)));
    expect(res.status).toBe(200);
    const body = await expectShape(
      UserUnlockSignInResponse,
      res,
      'POST /api/users/{id}/unlock-sign-in 200',
    );
    expect(body).toEqual({ ok: true, wasLocked: true });

    expect((await login('victim', PASSWORD, '198.51.100.4')).status).toBe(200);

    await new Promise((r) => setImmediate(r));
    const { rows } = await queryAuditEvents(
      { action: 'user.unlock_sign_in' },
      { limit: 10, offset: 0 },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.targetKind).toBe('user');
    expect(rows[0]?.targetId).toBe(String(u.id));
  });

  it('reports wasLocked false for an account that was not locked', async () => {
    const admin = await makeUser('root', 'admin');
    const u = await makeUser('calm');
    const res = await unlock(...unlockReq(u.id, await cookieFor(admin.id)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, wasLocked: false });
  });

  it('is admin only', async () => {
    const member = await makeUser('member');
    const u = await makeUser('victim');
    await lockOut('victim');
    const res = await unlock(...unlockReq(u.id, await cookieFor(member.id)));
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'POST /api/users/{id}/unlock-sign-in 403');
    expect((await login('victim', PASSWORD, '198.51.100.4')).status).toBe(429);
  });

  it('404s an unknown user and 400s a bad id', async () => {
    const admin = await makeUser('root', 'admin');
    const cookie = await cookieFor(admin.id);
    const missing = await unlock(...unlockReq(9999, cookie));
    expect(missing.status).toBe(404);
    await expectShape(MessageResponse, missing, 'POST /api/users/{id}/unlock-sign-in 404');
    const bad = await unlock(...unlockReq('abc', cookie));
    expect(bad.status).toBe(400);
    await expectShape(MessageResponse, bad, 'POST /api/users/{id}/unlock-sign-in 400');
  });
});

describe('unlock-sign-in with delegated credentials', () => {
  function bareReq(id: number, headers: Record<string, string> = {}) {
    return unlock(
      new Request(`http://localhost/api/users/${id}/unlock-sign-in`, { method: 'POST', headers }),
      { params: Promise.resolve({ id: String(id) }) },
    );
  }

  it('a personal API key or AI agent gets 403 for an admin target; the lockout stays', async () => {
    const admin = await makeUser('boss@example.com', 'admin');
    const other = await makeUser('other-admin@example.com', 'admin');
    await lockOut(other.username);
    const key = (await generateApiKey(admin.id, 'ops')).plaintext;
    expect((await bareReq(other.id, { authorization: `Bearer ${key}` })).status).toBe(403);
    const agentRes = await runAsAgent(
      {
        userId: admin.id,
        role: 'admin',
        username: admin.username,
        grantId: 1,
        access: 'full',
        clientName: 'Agent',
        publicOrigin: 'http://localhost',
      },
      () => bareReq(other.id),
    );
    expect(agentRes.status).toBe(403);
    expect((await login(other.username, PASSWORD, '198.51.100.4')).status).toBe(429);
  });

  it('a personal API key can still unlock a member', async () => {
    const admin = await makeUser('boss2@example.com', 'admin');
    const member = await makeUser('member@example.com');
    await lockOut(member.username);
    const key = (await generateApiKey(admin.id, 'ops')).plaintext;
    expect((await bareReq(member.id, { authorization: `Bearer ${key}` })).status).toBe(200);
  });
});
