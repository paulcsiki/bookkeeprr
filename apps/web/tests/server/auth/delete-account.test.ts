import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { createSession, getSessionByToken } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { DELETE } from '@/app/api/auth/me/route';
import { issueMobileToken } from '@/server/mobile/tokens';
import { expectShape } from '../../helpers/assert-spec';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { AuthOkResponse } from '@/server/openapi/schemas/auth';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function makeUserWithSession(
  username = 'alice',
  password = 'hunter22correct',
  role: 'admin' | 'user' = 'user',
): Promise<{ userId: number; token: string; passwordHash: string }> {
  const passwordHash = await hashPassword(password);
  const user = await insertUser({
    username,
    passwordHash,
    role,
    mustChangePassword: false,
  });
  const session = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  return { userId: user.id, token: session.token, passwordHash };
}

function deleteReq(cookie: string | null, body?: unknown, bearer?: string): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie !== null) headers.cookie = cookie;
  if (bearer !== undefined) headers.authorization = `Bearer ${bearer}`;
  return withCookiesShim(
    new Request('http://localhost/api/auth/me', {
      method: 'DELETE',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
}

describe('DELETE /api/auth/me', () => {
  it('deletes the account when authenticated with a mobile bearer token', async () => {
    const { userId } = await makeUserWithSession('bearer-del', 'hunter22correct');
    const issued = await issueMobileToken(userId, { label: 'iPad' });
    const res = await DELETE(deleteReq(null, { currentPassword: 'hunter22correct' }, issued.token));
    expect(res.status).toBe(200);
    expect(await getUser(userId)).toBeNull();
  });

  it('refuses to delete the only enabled admin (409) and keeps the account', async () => {
    const { userId, token } = await makeUserWithSession('solo-admin', 'correctpassword', 'admin');
    const res = await DELETE(
      deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'correctpassword' }),
    );
    expect(res.status).toBe(409);
    await expectShape(MessageResponse, res, 'DELETE /api/auth/me (sole admin)');
    const body = (await res.json()) as { message: string };
    expect(body.message).toMatch(/only admin/i);
    expect(await getUser(userId)).not.toBeNull();
    // The session survives the refusal.
    expect(await getSessionByToken(token)).not.toBeNull();
  });

  it('a disabled second admin does not count toward the guard', async () => {
    const { token } = await makeUserWithSession('admin-a', 'correctpassword', 'admin');
    const other = await makeUserWithSession('admin-b', 'correctpassword', 'admin');
    await updateUser(other.userId, { disabled: true });
    const res = await DELETE(
      deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'correctpassword' }),
    );
    expect(res.status).toBe(409);
  });

  it('lets an admin delete themselves when another enabled admin exists', async () => {
    const { userId, token } = await makeUserWithSession('admin-c', 'correctpassword', 'admin');
    await makeUserWithSession('admin-d', 'correctpassword', 'admin');
    const res = await DELETE(
      deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'correctpassword' }),
    );
    expect(res.status).toBe(200);
    expect(await getUser(userId)).toBeNull();
  });

  it('returns 401 when unauthenticated', async () => {
    const res = await DELETE(deleteReq(null, { currentPassword: 'anything' }));
    expect(res.status).toBe(401);
  });

  it('returns 403 with a message when password is incorrect (401 would sign the client out)', async () => {
    const { token } = await makeUserWithSession('bob', 'correctpassword');
    const res = await DELETE(
      deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'wrongpassword' }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toBe('Current password incorrect');
  });

  it('returns 400 when currentPassword is missing from body', async () => {
    const { token } = await makeUserWithSession('carol', 'correctpassword');
    const res = await DELETE(deleteReq(`bookkeeprr_session=${token}`, {}));
    expect(res.status).toBe(400);
  });

  it('deletes the user when the correct password is supplied', async () => {
    const { userId, token } = await makeUserWithSession('dave', 'correctpassword');
    const res = await DELETE(
      deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'correctpassword' }),
    );
    expect(res.status).toBe(200);
    await expectShape(AuthOkResponse, res, 'DELETE /api/auth/me');
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
    // User is gone.
    expect(await getUser(userId)).toBeNull();
  });

  it('deletes all sessions when the user is deleted', async () => {
    const { userId, token } = await makeUserWithSession('eve', 'correctpassword');
    // Create a second session.
    const s2 = await createSession({ userId, userAgent: null, ipAddress: null });

    await DELETE(deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'correctpassword' }));

    expect(await getSessionByToken(token)).toBeNull();
    expect(await getSessionByToken(s2.token)).toBeNull();
  });

  it('clears the session cookie in the response', async () => {
    const { token } = await makeUserWithSession('frank', 'correctpassword');
    const res = await DELETE(
      deleteReq(`bookkeeprr_session=${token}`, { currentPassword: 'correctpassword' }),
    );
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('bookkeeprr_session=');
    expect(setCookie).toContain('Max-Age=0');
  });
});
