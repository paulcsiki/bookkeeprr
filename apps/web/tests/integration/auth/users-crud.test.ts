import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import {
  insertUser,
  insertOidcUser,
  insertForwardAuthUser,
  getUser,
  getUserByUsername,
  updateUser,
} from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { generateApiKey } from '@/server/db/api-keys';
import { runAsAgent } from '@/server/mcp/agent-context';
import { issueMobileToken } from '@/server/mobile/tokens';
import { GET as listGET, POST as listPOST } from '@/app/api/users/route';
import { PATCH as patchById, DELETE as deleteById } from '@/app/api/users/[id]/route';
import { POST as resetPassword } from '@/app/api/users/[id]/reset-password/route';
import { expectShape } from '../../helpers/assert-spec';
import {
  UserCreatedResponse,
  UserOkResponse,
  UsersListResponse,
} from '@/server/openapi/schemas/users';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
let adminId: number;
let adminToken: string;
let userToken: string;
let userId: number;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('adminpass'),
    role: 'admin',
    mustChangePassword: false,
  });
  adminId = admin.id;
  const adminSession = await createSession({
    userId: admin.id,
    userAgent: null,
    ipAddress: null,
  });
  adminToken = adminSession.token;
  const user = await insertUser({
    username: 'regular',
    passwordHash: await hashPassword('userpass'),
    role: 'user',
    mustChangePassword: false,
  });
  userId = user.id;
  const userSession = await createSession({
    userId: user.id,
    userAgent: null,
    ipAddress: null,
  });
  userToken = userSession.token;
});
afterEach(() => h.cleanup());

function req(method: string, body: unknown, token: string): Request {
  return new Request('http://localhost/api/users/x', {
    method,
    headers: {
      'content-type': 'application/json',
      cookie: `bookkeeprr_session=${token}`,
    },
    body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body),
  });
}

describe('GET /api/users', () => {
  it('admin can list users', async () => {
    const r = await listGET(req('GET', null, adminToken));
    expect(r.status).toBe(200);
    await expectShape(UsersListResponse, r, 'GET /api/users');
    const body = (await r.json()) as { users: Array<{ username: string }> };
    expect(body.users.map((u) => u.username).sort()).toEqual(['admin', 'regular']);
  });

  it('non-admin gets 403', async () => {
    const r = await listGET(req('GET', null, userToken));
    expect(r.status).toBe(403);
  });

  it('omits passwordHash in response', async () => {
    const r = await listGET(req('GET', null, adminToken));
    const body = (await r.json()) as { users: Array<Record<string, unknown>> };
    for (const u of body.users) {
      expect(u.passwordHash).toBeUndefined();
      expect(u.password_hash).toBeUndefined();
    }
  });
});

describe('POST /api/users', () => {
  it('admin creates a new user', async () => {
    const r = await listPOST(
      req(
        'POST',
        { username: 'newbie', password: 'password123', role: 'user', mustChangePassword: true },
        adminToken,
      ),
    );
    expect(r.status).toBe(201);
    await expectShape(UserCreatedResponse, r, 'POST /api/users');
    const created = await getUserByUsername('newbie');
    expect(created?.role).toBe('user');
    expect(created?.mustChangePassword).toBe(true);
  });

  it('non-admin gets 403', async () => {
    const r = await listPOST(
      req('POST', { username: 'x', password: 'password123', role: 'user' }, userToken),
    );
    expect(r.status).toBe(403);
  });

  it('rejects weak password', async () => {
    const r = await listPOST(
      req('POST', { username: 'weak', password: 'short', role: 'user' }, adminToken),
    );
    expect(r.status).toBe(400);
  });

  it('returns 409 on duplicate username', async () => {
    const r = await listPOST(
      req('POST', { username: 'admin', password: 'password123', role: 'user' }, adminToken),
    );
    expect(r.status).toBe(409);
  });
});

describe('PATCH /api/users/[id]', () => {
  it('admin can change role', async () => {
    const r = await patchById(req('PATCH', { role: 'admin' }, adminToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(200);
    await expectShape(UserOkResponse, r, 'PATCH /api/users/{id}');
    const reload = await getUser(userId);
    expect(reload!.role).toBe('admin');
  });

  it('disabling a user also deletes their mobile tokens and sign-in codes', async () => {
    const { countMobileTokensForUser } = await import('@/server/mobile/tokens');
    const { createExchangeCode, consumeExchangeCode } =
      await import('@/server/mobile/exchange-codes');
    await issueMobileToken(userId);
    const code = await createExchangeCode(userId);
    const r = await patchById(req('PATCH', { disabled: true }, adminToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(200);
    expect(await countMobileTokensForUser(userId)).toBe(0);
    expect(await consumeExchangeCode(code)).toBeNull();
  });

  it('admin can disable a user', async () => {
    const r = await patchById(req('PATCH', { disabled: true }, adminToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(200);
    const reload = await getUser(userId);
    expect(reload!.disabled).toBe(true);
  });

  it('last-admin guard prevents demoting the only admin', async () => {
    const r = await patchById(req('PATCH', { role: 'user' }, adminToken), {
      params: Promise.resolve({ id: String(adminId) }),
    });
    expect(r.status).toBe(409);
  });

  it('admin cannot disable themselves', async () => {
    const r = await patchById(req('PATCH', { disabled: true }, adminToken), {
      params: Promise.resolve({ id: String(adminId) }),
    });
    expect(r.status).toBe(409);
  });

  it('a disabled second admin does not lift the last-admin guard', async () => {
    const other = await insertUser({
      username: 'admin-disabled',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    });
    await updateUser(other.id, { disabled: true });
    const r = await patchById(req('PATCH', { role: 'user' }, adminToken), {
      params: Promise.resolve({ id: String(adminId) }),
    });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { message: string }).message).toMatch(/only admin/i);
  });

  it('a disabled admin can be demoted while another enabled admin exists', async () => {
    const disabledAdmin = await insertUser({
      username: 'old-admin',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    });
    await updateUser(disabledAdmin.id, { disabled: true });
    const r = await patchById(req('PATCH', { role: 'user' }, adminToken), {
      params: Promise.resolve({ id: String(disabledAdmin.id) }),
    });
    expect(r.status).toBe(200);
    expect((await getUser(disabledAdmin.id))!.role).toBe('user');
  });

  it('non-admin gets 403', async () => {
    const r = await patchById(req('PATCH', { role: 'admin' }, userToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(403);
  });
});

describe('DELETE /api/users/[id]', () => {
  it('admin can delete a user', async () => {
    const r = await deleteById(req('DELETE', null, adminToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(204);
    expect(await getUser(userId)).toBeNull();
  });

  it('last-admin guard prevents deleting the only admin', async () => {
    const r = await deleteById(req('DELETE', null, adminToken), {
      params: Promise.resolve({ id: String(adminId) }),
    });
    expect(r.status).toBe(409);
  });

  it('a disabled admin can be deleted while another enabled admin exists', async () => {
    const disabledAdmin = await insertUser({
      username: 'gone-admin',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    });
    await updateUser(disabledAdmin.id, { disabled: true });
    const r = await deleteById(req('DELETE', null, adminToken), {
      params: Promise.resolve({ id: String(disabledAdmin.id) }),
    });
    expect(r.status).toBe(204);
  });

  it('admin cannot delete themselves even with other admins', async () => {
    await insertUser({
      username: 'admin2',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    });
    const r = await deleteById(req('DELETE', null, adminToken), {
      params: Promise.resolve({ id: String(adminId) }),
    });
    expect(r.status).toBe(409);
  });

  it('non-admin gets 403', async () => {
    const r = await deleteById(req('DELETE', null, userToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(403);
  });
});

describe('POST /api/users/[id]/reset-password', () => {
  it('admin resets target user password and revokes their sessions', async () => {
    const { getSessionByToken } = await import('@/server/db/sessions');
    const userSession = await createSession({
      userId,
      userAgent: null,
      ipAddress: null,
    });
    const r = await resetPassword(
      req('POST', { newPassword: 'newpassword12', mustChangePassword: true }, adminToken),
      { params: Promise.resolve({ id: String(userId) }) },
    );
    expect(r.status).toBe(200);
    await expectShape(UserOkResponse, r, 'POST /api/users/{id}/reset-password');
    const reload = await getUser(userId);
    expect(reload!.mustChangePassword).toBe(true);
    expect(await getSessionByToken(userSession.token)).toBeNull();
  });

  it("revokes the target user's AI agent grants", async () => {
    const { registerClient, createGrant, listActiveGrantsForUser } =
      await import('@/server/oauth/store');
    const client = await registerClient({
      clientName: 'Agent',
      redirectUris: ['http://localhost/cb'],
    });
    await createGrant({ userId, clientId: client.id, access: 'full', days: 30 });
    expect(await listActiveGrantsForUser(userId)).toHaveLength(1);
    const r = await resetPassword(req('POST', { newPassword: 'newpassword12' }, adminToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(200);
    expect(await listActiveGrantsForUser(userId)).toHaveLength(0);
  });

  it('rejects weak password', async () => {
    const r = await resetPassword(req('POST', { newPassword: 'short' }, adminToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(400);
  });

  it('refuses a single sign-on account (no local password) with 409', async () => {
    const sso = await insertOidcUser({
      username: 'sso@example.com',
      role: 'user',
      oidcIssuer: 'https://idp.example.com',
      oidcSubject: 'sub-1',
      email: 'sso@example.com',
    });
    const r = await resetPassword(req('POST', { newPassword: 'newpassword12' }, adminToken), {
      params: Promise.resolve({ id: String(sso.id) }),
    });
    expect(r.status).toBe(409);
    const body = await expectShape(MessageResponse, r, 'POST /api/users/{id}/reset-password');
    expect(body.message).toMatch(/single sign-on/);
    const reload = await getUser(sso.id);
    expect(reload!.passwordHash).toBeNull();
    expect(reload!.mustChangePassword).toBe(false);
  });

  it('refuses a reverse-proxy account with 409', async () => {
    const fa = await insertForwardAuthUser({
      username: 'proxy@example.com',
      role: 'user',
      email: 'proxy@example.com',
    });
    const r = await resetPassword(req('POST', { newPassword: 'newpassword12' }, adminToken), {
      params: Promise.resolve({ id: String(fa.id) }),
    });
    expect(r.status).toBe(409);
    const body = (await r.json()) as { message: string };
    expect(body.message).toMatch(/reverse-proxy sign-in/);
    expect((await getUser(fa.id))!.passwordHash).toBeNull();
  });

  it("403 when an admin's personal API key resets its own owner's password", async () => {
    const before = (await getUser(adminId))!.passwordHash;
    const key = await generateApiKey(adminId, 'leaked');
    const r = await resetPassword(
      new Request(`http://localhost/api/users/${adminId}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key.plaintext}` },
        body: JSON.stringify({ newPassword: 'takeover-pass-12', mustChangePassword: false }),
      }),
      { params: Promise.resolve({ id: String(adminId) }) },
    );
    expect(r.status).toBe(403);
    expect(((await r.json()) as { message: string }).message).toMatch(/API key/);
    expect((await getUser(adminId))!.passwordHash).toBe(before);
  });

  it("an admin's personal API key may still reset another user's password", async () => {
    const key = await generateApiKey(adminId, 'ops');
    const r = await resetPassword(
      new Request(`http://localhost/api/users/${userId}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key.plaintext}` },
        body: JSON.stringify({ newPassword: 'newpassword12' }),
      }),
      { params: Promise.resolve({ id: String(userId) }) },
    );
    expect(r.status).toBe(200);
  });

  it('an admin resets their own password with a mobile Bearer token', async () => {
    const { token } = await issueMobileToken(adminId);
    const r = await resetPassword(
      new Request(`http://localhost/api/users/${adminId}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ newPassword: 'newpassword12', mustChangePassword: false }),
      }),
      { params: Promise.resolve({ id: String(adminId) }) },
    );
    expect(r.status).toBe(200);
    expect(await verifyPassword('newpassword12', (await getUser(adminId))!.passwordHash!)).toBe(
      true,
    );
  });

  it('non-admin gets 403', async () => {
    const r = await resetPassword(req('POST', { newPassword: 'newpassword12' }, userToken), {
      params: Promise.resolve({ id: String(userId) }),
    });
    expect(r.status).toBe(403);
  });
});

describe('admin personal API keys get narrower user management', () => {
  function keyReq(method: string, body: unknown, key: string, path = '/api/users'): Request {
    return new Request(`http://localhost${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
  }

  it('POST /api/users: forces mustChangePassword and refuses role admin', async () => {
    const key = (await generateApiKey(adminId, 'ops')).plaintext;
    const made = await listPOST(
      keyReq(
        'POST',
        {
          username: 'new@example.com',
          password: 'newpassword12',
          role: 'user',
          mustChangePassword: false,
        },
        key,
      ),
    );
    expect(made.status).toBe(201);
    expect((await getUserByUsername('new@example.com'))!.mustChangePassword).toBe(true);

    const admin = await listPOST(
      keyReq(
        'POST',
        { username: 'boss@example.com', password: 'newpassword12', role: 'admin' },
        key,
      ),
    );
    expect(admin.status).toBe(403);
    expect(await getUserByUsername('boss@example.com')).toBeNull();
  });

  it('PATCH /api/users/[id]: refuses promoting to admin, still allows other changes', async () => {
    const key = (await generateApiKey(adminId, 'ops')).plaintext;
    const promote = await patchById(
      keyReq('PATCH', { role: 'admin' }, key, `/api/users/${userId}`),
      {
        params: Promise.resolve({ id: String(userId) }),
      },
    );
    expect(promote.status).toBe(403);
    expect((await getUser(userId))!.role).toBe('user');
    const disable = await patchById(
      keyReq('PATCH', { disabled: true }, key, `/api/users/${userId}`),
      { params: Promise.resolve({ id: String(userId) }) },
    );
    expect(disable.status).toBe(200);
  });

  it('reset-password: refuses any admin target, not only the key owner', async () => {
    const other = await insertUser({
      username: 'admin2',
      passwordHash: await hashPassword('adminpass'),
      role: 'admin',
      mustChangePassword: false,
    });
    const before = (await getUser(other.id))!.passwordHash;
    const key = (await generateApiKey(adminId, 'ops')).plaintext;
    const r = await resetPassword(
      keyReq(
        'POST',
        { newPassword: 'takeover-pass-12' },
        key,
        `/api/users/${other.id}/reset-password`,
      ),
      { params: Promise.resolve({ id: String(other.id) }) },
    );
    expect(r.status).toBe(403);
    expect((await getUser(other.id))!.passwordHash).toBe(before);
  });

  it('a session cookie keeps the full admin powers', async () => {
    const r = await listPOST(
      req(
        'POST',
        {
          username: 'boss2@example.com',
          password: 'newpassword12',
          role: 'admin',
          mustChangePassword: false,
        },
        adminToken,
      ),
    );
    expect(r.status).toBe(201);
    expect((await getUserByUsername('boss2@example.com'))!.mustChangePassword).toBe(false);
  });
});

describe('AI agents get the same narrower user management as API keys', () => {
  const asAgent = <T>(fn: () => Promise<T>): Promise<T> =>
    runAsAgent(
      {
        userId: adminId,
        role: 'admin',
        username: 'admin',
        grantId: 1,
        access: 'full',
        clientName: 'Agent',
        publicOrigin: 'http://localhost',
      },
      fn,
    );
  function bare(method: string, body: unknown, path: string): Request {
    return new Request(`http://localhost${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('POST /api/users: members yes (forced change), admins 403', async () => {
    const member = await asAgent(() =>
      listPOST(
        bare(
          'POST',
          {
            username: 'm@example.com',
            password: 'newpassword12',
            role: 'user',
            mustChangePassword: false,
          },
          '/api/users',
        ),
      ),
    );
    expect(member.status).toBe(201);
    expect((await getUserByUsername('m@example.com'))!.mustChangePassword).toBe(true);
    const admin = await asAgent(() =>
      listPOST(
        bare(
          'POST',
          { username: 'a@example.com', password: 'newpassword12', role: 'admin' },
          '/api/users',
        ),
      ),
    );
    expect(admin.status).toBe(403);
    expect(await getUserByUsername('a@example.com')).toBeNull();
  });

  it('PATCH /api/users/[id]: promoting to admin is 403', async () => {
    const r = await asAgent(() =>
      patchById(bare('PATCH', { role: 'admin' }, `/api/users/${userId}`), {
        params: Promise.resolve({ id: String(userId) }),
      }),
    );
    expect(r.status).toBe(403);
    expect((await getUser(userId))!.role).toBe('user');
  });

  it("reset-password: another admin's password is 403", async () => {
    const other = await insertUser({
      username: 'admin3',
      passwordHash: await hashPassword('adminpass'),
      role: 'admin',
      mustChangePassword: false,
    });
    const before = (await getUser(other.id))!.passwordHash;
    const r = await asAgent(() =>
      resetPassword(
        bare('POST', { newPassword: 'takeover-pass-12' }, `/api/users/${other.id}/reset-password`),
        {
          params: Promise.resolve({ id: String(other.id) }),
        },
      ),
    );
    expect(r.status).toBe(403);
    expect((await getUser(other.id))!.passwordHash).toBe(before);
  });
});

describe('delegated credentials cannot demote, disable or re-enable an admin', () => {
  async function otherAdmin(disabled = false) {
    const a = await insertUser({
      username: `admin-${disabled ? 'off' : 'on'}`,
      passwordHash: await hashPassword('adminpass'),
      role: 'admin',
      mustChangePassword: false,
    });
    if (disabled) await updateUser(a.id, { disabled: true });
    return a.id;
  }
  const agentCtx = {
    role: 'admin' as const,
    username: 'admin',
    grantId: 1,
    access: 'full' as const,
    clientName: 'Agent',
    publicOrigin: 'http://localhost',
  };
  async function patchAs(
    who: 'key' | 'agent' | 'cookie',
    id: number,
    body: unknown,
  ): Promise<Response> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (who === 'key')
      headers.authorization = `Bearer ${(await generateApiKey(adminId, 'k')).plaintext}`;
    if (who === 'cookie') headers.cookie = `bookkeeprr_session=${adminToken}`;
    const run = () =>
      patchById(
        new Request(`http://localhost/api/users/${id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: String(id) }) },
      );
    return who === 'agent' ? runAsAgent({ ...agentCtx, userId: adminId }, run) : run();
  }

  it.each(['key', 'agent'] as const)('%s: demoting an admin is 403', async (who) => {
    const id = await otherAdmin();
    expect((await patchAs(who, id, { role: 'user' })).status).toBe(403);
    expect((await getUser(id))!.role).toBe('admin');
  });

  it.each(['key', 'agent'] as const)('%s: disabling an admin is 403', async (who) => {
    const id = await otherAdmin();
    expect((await patchAs(who, id, { disabled: true })).status).toBe(403);
    expect((await getUser(id))!.disabled).toBe(false);
  });

  it.each(['key', 'agent'] as const)('%s: re-enabling a disabled admin is 403', async (who) => {
    const id = await otherAdmin(true);
    expect((await patchAs(who, id, { disabled: false })).status).toBe(403);
    expect((await getUser(id))!.disabled).toBe(true);
  });

  it.each(['key', 'agent'] as const)('%s: disabling a member still works', async (who) => {
    expect((await patchAs(who, userId, { disabled: true })).status).toBe(200);
  });

  it('the admin session cookie can still demote and disable admins', async () => {
    const id = await otherAdmin();
    expect((await patchAs('cookie', id, { role: 'user' })).status).toBe(200);
    expect((await patchAs('cookie', id, { disabled: true })).status).toBe(200);
  });
});

describe('delegated credentials cannot delete an admin', () => {
  async function delAs(who: 'key' | 'agent' | 'cookie', id: number): Promise<Response> {
    const headers: Record<string, string> = {};
    if (who === 'key') {
      headers.authorization = `Bearer ${(await generateApiKey(adminId, 'k')).plaintext}`;
    }
    if (who === 'cookie') headers.cookie = `bookkeeprr_session=${adminToken}`;
    const run = () =>
      deleteById(new Request(`http://localhost/api/users/${id}`, { method: 'DELETE', headers }), {
        params: Promise.resolve({ id: String(id) }),
      });
    return who === 'agent'
      ? runAsAgent(
          {
            userId: adminId,
            role: 'admin',
            username: 'admin',
            grantId: 1,
            access: 'full',
            clientName: 'Agent',
            publicOrigin: 'http://localhost',
          },
          run,
        )
      : run();
  }
  async function otherAdmin(): Promise<number> {
    return (
      await insertUser({
        username: 'admin-del',
        passwordHash: await hashPassword('adminpass'),
        role: 'admin',
        mustChangePassword: false,
      })
    ).id;
  }

  it.each(['key', 'agent'] as const)('%s: deleting an admin is 403', async (who) => {
    const id = await otherAdmin();
    expect((await delAs(who, id)).status).toBe(403);
    expect(await getUser(id)).not.toBeNull();
  });

  it.each(['key', 'agent'] as const)('%s: deleting a member still works', async (who) => {
    expect((await delAs(who, userId)).status).toBe(204);
    expect(await getUser(userId)).toBeNull();
  });

  it('the admin session cookie can still delete an admin', async () => {
    const id = await otherAdmin();
    expect((await delAs('cookie', id)).status).toBe(204);
  });
});

describe('reset-password with a personal API key', () => {
  it('always forces a password change on the member', async () => {
    const key = (await generateApiKey(adminId, 'ops')).plaintext;
    const r = await resetPassword(
      new Request(`http://localhost/api/users/${userId}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ newPassword: 'newpassword12', mustChangePassword: false }),
      }),
      { params: Promise.resolve({ id: String(userId) }) },
    );
    expect(r.status).toBe(200);
    expect((await getUser(userId))!.mustChangePassword).toBe(true);
  });

  it('answers 403 (not 409) for a single sign-on admin', async () => {
    const sso = await insertOidcUser({
      username: 'sso-admin@example.com',
      role: 'admin',
      oidcIssuer: 'https://idp.example.com',
      oidcSubject: 'sub-admin',
      email: 'sso-admin@example.com',
    });
    const key = (await generateApiKey(adminId, 'ops')).plaintext;
    const r = await resetPassword(
      new Request(`http://localhost/api/users/${sso.id}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ newPassword: 'newpassword12' }),
      }),
      { params: Promise.resolve({ id: String(sso.id) }) },
    );
    expect(r.status).toBe(403);
  });
});
