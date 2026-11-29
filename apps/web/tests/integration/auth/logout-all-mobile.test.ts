/**
 * POST /api/auth/logout/all accepts the user's own sign-in only: a browser
 * session cookie or the mobile app's Bearer token. A personal API key or an
 * AI agent is refused with 403 (the caller is authenticated, so a 401 would
 * sign a client out for nothing). The mobile caller is signed out too.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { createSession, getSessionByToken } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken, validateBearerToken } from '@/server/mobile/tokens';
import { generateApiKey } from '@/server/db/api-keys';
import { runAsAgent } from '@/server/mcp/agent-context';
import { getOrCreateCalendarFeedToken } from '@/server/db/calendar-feed';
import {
  knownDeviceMatchesUser,
  signKnownDeviceToken,
  verifyKnownDeviceToken,
} from '@/server/auth/known-device';
import { POST as logoutAll } from '@/app/api/auth/logout/all/route';
import { listPushDeviceTokensForUsers, upsertPushDevice } from '@/server/db/mobile-push-devices';
import { expectShape } from '../../helpers/assert-spec';
import { LogoutAllResponse } from '@/server/openapi/schemas/auth';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
let userId: number;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
  const u = await insertUser({
    username: 'alice@example.com',
    passwordHash: await hashPassword('hunter22-correct'),
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

const req = (headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost:3000/api/auth/logout/all', { method: 'POST', headers });

describe('POST /api/auth/logout/all credential gate', () => {
  it('signs out everywhere with a session cookie and replaces the feed link', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const { token: bearer } = await issueMobileToken(userId);
    const feed = await getOrCreateCalendarFeedToken(userId);
    await upsertPushDevice({
      userId,
      deviceToken: 'lost-phone',
      platform: 'ios',
      snsEndpointArn: null,
    });

    const res = await logoutAll(req({ cookie: `bookkeeprr_session=${s.token}` }));
    expect(res.status).toBe(200);
    await expectShape(LogoutAllResponse, res, 'POST /api/auth/logout/all (cookie)');

    expect(await getSessionByToken(s.token)).toBeNull();
    expect(await validateBearerToken(bearer)).toBeNull();
    expect(await getOrCreateCalendarFeedToken(userId)).not.toBe(feed);
    // A signed-out (or lost) phone stops receiving the account's notifications.
    expect(await listPushDeviceTokensForUsers([userId])).toEqual([]);
  });

  it('signs out everywhere with a mobile Bearer token, including that token', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const { token: mine } = await issueMobileToken(userId);
    const { token: otherPhone } = await issueMobileToken(userId);
    const feed = await getOrCreateCalendarFeedToken(userId);

    const res = await logoutAll(req({ authorization: `Bearer ${mine}` }));
    expect(res.status).toBe(200);
    const body = await expectShape(LogoutAllResponse, res, 'POST /api/auth/logout/all (mobile)');
    expect(body.ok).toBe(true);
    // No browser cookie juggling for a Bearer caller.
    expect(res.headers.get('set-cookie')).toBeNull();

    expect(await validateBearerToken(mine)).toBeNull();
    expect(await validateBearerToken(otherPhone)).toBeNull();
    expect(await getSessionByToken(s.token)).toBeNull();
    expect(await getOrCreateCalendarFeedToken(userId)).not.toBe(feed);
  });

  it('keeps the asking phone known: an opportunistic token without a full one', async () => {
    const { token } = await issueMobileToken(userId);
    const res = await logoutAll(req({ authorization: `Bearer ${token}` }));
    const body = await expectShape(LogoutAllResponse, res, 'POST /api/auth/logout/all (mobile)');
    expect(body.knownDeviceToken).toBeDefined();
    const claim = await verifyKnownDeviceToken(body.knownDeviceToken!);
    expect(claim?.opportunistic).toBe(true);
    expect(await knownDeviceMatchesUser(claim!, (await getUser(userId))!)).toBe(true);
  });

  it('keeps a full known-device token full for the asking phone', async () => {
    const { token } = await issueMobileToken(userId);
    const device = await signKnownDeviceToken((await getUser(userId))!);
    const res = await logoutAll(
      req({ authorization: `Bearer ${token}`, 'x-bookkeeprr-device': device }),
    );
    const body = await expectShape(LogoutAllResponse, res, 'POST /api/auth/logout/all (mobile)');
    const claim = await verifyKnownDeviceToken(body.knownDeviceToken!);
    expect(claim?.opportunistic).toBe(false);
    expect(await knownDeviceMatchesUser(claim!, (await getUser(userId))!)).toBe(true);
    // The old one died with the rest.
    const old = await verifyKnownDeviceToken(device);
    expect(await knownDeviceMatchesUser(old!, (await getUser(userId))!)).toBe(false);
  });

  it('403s a personal API key and revokes nothing', async () => {
    const { token: bearer } = await issueMobileToken(userId);
    const key = await generateApiKey(userId, 'scripts');
    const res = await logoutAll(req({ authorization: `Bearer ${key.plaintext}` }));
    expect(res.status).toBe(403);
    const body = await expectShape(MessageResponse, res, 'POST /api/auth/logout/all (403 key)');
    expect(body.message).toMatch(/API key/);
    expect(await validateBearerToken(bearer)).not.toBeNull();
  });

  it('403s an AI agent and revokes nothing', async () => {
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
      () => logoutAll(req()),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'POST /api/auth/logout/all (403 agent)');
    expect(await validateBearerToken(bearer)).not.toBeNull();
  });

  it('401s an unknown Bearer token', async () => {
    const res = await logoutAll(req({ authorization: 'Bearer not-a-real-token' }));
    expect(res.status).toBe(401);
    await expectShape(MessageResponse, res, 'POST /api/auth/logout/all (401)');
  });

  it('401s a disabled user with a still-valid mobile token', async () => {
    const { token } = await issueMobileToken(userId);
    await updateUser(userId, { disabled: true });
    const res = await logoutAll(req({ authorization: `Bearer ${token}` }));
    expect(res.status).toBe(401);
  });
});
