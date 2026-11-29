/**
 * POST /api/auth/change-password accepts the user's own sign-in only: a
 * browser session cookie or the mobile app's Bearer token. A personal API key
 * or an AI agent is refused with 403. The calling phone stays signed in (same
 * token, fresh known-device token) while every other credential is revoked.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import {
  getUser,
  insertForwardAuthUser,
  insertOidcUser,
  insertUser,
  updateUser,
} from '@/server/db/users';
import { createSession, getSessionByToken } from '@/server/db/sessions';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { issueMobileToken, validateBearerToken } from '@/server/mobile/tokens';
import { generateApiKey } from '@/server/db/api-keys';
import { runAsAgent } from '@/server/mcp/agent-context';
import { resetSignInLimits } from '@/server/auth/sign-in-limiter';
import {
  knownDeviceMatchesUser,
  signKnownDeviceToken,
  verifyKnownDeviceToken,
} from '@/server/auth/known-device';
import { POST as changePassword } from '@/app/api/auth/change-password/route';
import { GET as mobileMe } from '@/app/api/mobile/me/route';
import { expectShape } from '../../helpers/assert-spec';
import { ChangePasswordResponse } from '@/server/openapi/schemas/auth';
import { MessageResponse } from '@/server/openapi/schemas/common';

const OLD = 'hunter22-correct';
const NEW = 'brand-new-passphrase-9';

let h: SeedHandle;
let userId: number;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
  resetSignInLimits();
  const u = await insertUser({
    username: 'alice@example.com',
    passwordHash: await hashPassword(OLD),
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

const req = (headers: Record<string, string>, body: unknown) =>
  new NextRequest('http://localhost:3000/api/auth/change-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const passwordIs = async (plain: string): Promise<boolean> =>
  verifyPassword(plain, (await getUser(userId))!.passwordHash!);

describe('POST /api/auth/change-password with a mobile Bearer token', () => {
  it('reads the body when handed a plain Request (the standalone server does)', async () => {
    // A plain Request is wrapped in a NextRequest to authenticate it, which
    // takes over its body stream: the body must be read from that wrapper.
    const { token } = await issueMobileToken(userId);
    const plain = new Request('http://localhost:3000/api/auth/change-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ currentPassword: OLD, newPassword: NEW }),
    });
    const res = await changePassword(plain);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await passwordIs(NEW)).toBe(true);
  });

  it('changes the password and keeps the asking phone signed in', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const { token: mine } = await issueMobileToken(userId);
    const { token: otherPhone } = await issueMobileToken(userId);

    const res = await changePassword(
      req({ authorization: `Bearer ${mine}` }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(
      ChangePasswordResponse,
      res,
      'POST /api/auth/change-password (mobile)',
    );
    expect(body.ok).toBe(true);
    // No browser cookie for a Bearer caller.
    expect(res.headers.get('set-cookie')).toBeNull();

    // The phone that asked stays signed in with the very same token.
    expect(await validateBearerToken(mine)).not.toBeNull();
    const me = await mobileMe(
      new Request('http://localhost/api/mobile/me', {
        headers: { authorization: `Bearer ${mine}` },
      }),
    );
    expect(me.status).toBe(200);
    // Everything else is cut off.
    expect(await validateBearerToken(otherPhone)).toBeNull();
    expect(await getSessionByToken(s.token)).toBeNull();

    expect(await passwordIs(OLD)).toBe(false);
    expect(await passwordIs(NEW)).toBe(true);
  });

  it('hands back a fresh known-device token that matches the new credential epoch', async () => {
    const { token } = await issueMobileToken(userId);
    const oldDevice = await signKnownDeviceToken((await getUser(userId))!);
    const res = await changePassword(
      req(
        { authorization: `Bearer ${token}`, 'x-bookkeeprr-device': oldDevice },
        { currentPassword: OLD, newPassword: NEW },
      ),
    );
    const body = await expectShape(
      ChangePasswordResponse,
      res,
      'POST /api/auth/change-password (mobile)',
    );
    expect(body.knownDeviceToken).toBeDefined();
    const claim = await verifyKnownDeviceToken(body.knownDeviceToken!);
    expect(claim?.opportunistic).toBe(false);
    const user = (await getUser(userId))!;
    expect(await knownDeviceMatchesUser(claim!, user)).toBe(true);
    // The old one died with the change.
    const old = await verifyKnownDeviceToken(oldDevice);
    expect(await knownDeviceMatchesUser(old!, user)).toBe(false);
  });

  it('403s a wrong current password and changes nothing', async () => {
    const { token } = await issueMobileToken(userId);
    const { token: other } = await issueMobileToken(userId);
    const res = await changePassword(
      req(
        { authorization: `Bearer ${token}` },
        { currentPassword: 'nope-nope-nope', newPassword: NEW },
      ),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'POST /api/auth/change-password (403 wrong password)');
    expect(await passwordIs(OLD)).toBe(true);
    expect(await validateBearerToken(token)).not.toBeNull();
    expect(await validateBearerToken(other)).not.toBeNull();
  });

  it('400s a missing current password and a weak new password', async () => {
    const { token } = await issueMobileToken(userId);
    const missing = await changePassword(
      req({ authorization: `Bearer ${token}` }, { newPassword: NEW }),
    );
    expect(missing.status).toBe(400);
    const weak = await changePassword(
      req({ authorization: `Bearer ${token}` }, { currentPassword: OLD, newPassword: 'short' }),
    );
    expect(weak.status).toBe(400);
    expect(await passwordIs(OLD)).toBe(true);
  });

  it('400s an account without a local password', async () => {
    const sso = await insertOidcUser({
      username: 'sso@example.com',
      role: 'user',
      oidcIssuer: 'https://idp.example.com',
      oidcSubject: 'sub-1',
      email: null,
    });
    const { token } = await issueMobileToken(sso.id);
    const res = await changePassword(
      req({ authorization: `Bearer ${token}` }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(res.status).toBe(400);
  });

  it('tells a forward-auth account that single sign-on accounts have no password here', async () => {
    const fwd = await insertForwardAuthUser({
      username: 'proxy-user@example.com',
      role: 'user',
      email: null,
    });
    const { token } = await issueMobileToken(fwd.id);
    const res = await changePassword(
      req({ authorization: `Bearer ${token}` }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      message: 'Password change is not available for single sign-on accounts.',
    });
  });

  it('403s a personal API key and changes nothing', async () => {
    const { token: bearer } = await issueMobileToken(userId);
    const key = await generateApiKey(userId, 'scripts');
    const res = await changePassword(
      req({ authorization: `Bearer ${key.plaintext}` }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(res.status).toBe(403);
    const body = await expectShape(
      MessageResponse,
      res,
      'POST /api/auth/change-password (403 key)',
    );
    expect(body.message).toMatch(/API key/);
    expect(await passwordIs(OLD)).toBe(true);
    expect(await validateBearerToken(bearer)).not.toBeNull();
  });

  it('403s an AI agent and changes nothing', async () => {
    const { token: bearer } = await issueMobileToken(userId);
    const res = await runAsAgent(
      {
        userId,
        role: 'user',
        username: 'alice@example.com',
        grantId: 1,
        access: 'full',
        clientName: 'Agent',
        publicOrigin: 'http://localhost:3000',
      },
      () =>
        changePassword(
          req({ authorization: `Bearer ${bearer}` }, { currentPassword: OLD, newPassword: NEW }),
        ),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'POST /api/auth/change-password (403 agent)');
    expect(await passwordIs(OLD)).toBe(true);
    expect(await validateBearerToken(bearer)).not.toBeNull();
  });

  it('401s an unknown Bearer token and a disabled user', async () => {
    const unknown = await changePassword(
      req({ authorization: 'Bearer not-a-real-token' }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(unknown.status).toBe(401);
    await expectShape(MessageResponse, unknown, 'POST /api/auth/change-password (401)');

    const { token } = await issueMobileToken(userId);
    await updateUser(userId, { disabled: true });
    const disabled = await changePassword(
      req({ authorization: `Bearer ${token}` }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(disabled.status).toBe(401);
  });

  it('keeps the cookie path as it was: fresh cookie, no knownDeviceToken in the body', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const { token: bearer } = await issueMobileToken(userId);
    const res = await changePassword(
      req({ cookie: `bookkeeprr_session=${s.token}` }, { currentPassword: OLD, newPassword: NEW }),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(
      ChangePasswordResponse,
      res,
      'POST /api/auth/change-password (cookie)',
    );
    expect(body.knownDeviceToken).toBeUndefined();
    expect(res.headers.get('set-cookie')).toMatch(/bookkeeprr_session=/);
    expect(await getSessionByToken(s.token)).toBeNull();
    expect(await validateBearerToken(bearer)).toBeNull();
    expect(await passwordIs(NEW)).toBe(true);
  });
});
