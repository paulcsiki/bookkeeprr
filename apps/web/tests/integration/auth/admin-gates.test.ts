/**
 * requireAdmin and requireReadarrWriter accept the same credentials: a
 * session cookie, a mobile Bearer token, a personal API key and a cookie-less
 * forward-auth request all act as their user, gated on that user's role.
 * The system X-Api-Key is not a user: native admin routes refuse it (401),
 * Readarr writes accept it. Neither gate mints a session for a cookie-less
 * forward-auth request (the proxy already authenticated it).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, getUserByUsername } from '@/server/db/users';
import { createSession, listSessionsForUser } from '@/server/db/sessions';
import { issueMobileToken } from '@/server/mobile/tokens';
import { generateApiKey } from '@/server/db/api-keys';
import { apiKeySetting } from '@/server/db/settings/api-key';
import {
  forwardAuthConfigSetting,
  type ForwardAuthConfig,
} from '@/server/db/settings/forward-auth';
import { requireAdmin } from '@/server/auth/require-admin';
import { requireReadarrWriter } from '@/server/readarr/require-writer';

const FWD: ForwardAuthConfig = {
  enabled: true,
  trustedProxies: ['10.0.0.0/8'],
  userHeader: 'Remote-User',
  emailHeader: 'Remote-Email',
  groupsHeader: 'Remote-Groups',
  autoCreateUsers: true,
  allowedGroups: [],
  adminGroups: ['admins'],
};

let h: SeedHandle;
let adminId: number;
let memberId: number;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  await apiKeySetting.set({ key: 'system-key', createdAt: '2026-01-01T00:00:00Z' });
  adminId = (
    await insertUser({
      username: 'admin',
      passwordHash: 'x',
      role: 'admin',
      mustChangePassword: false,
    })
  ).id;
  memberId = (
    await insertUser({
      username: 'member',
      passwordHash: 'x',
      role: 'user',
      mustChangePassword: false,
    })
  ).id;
});
afterEach(() => h.cleanup());

function req(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/x', { method: 'POST', headers });
}

async function gateStatus(headers: Record<string, string>): Promise<number> {
  const r = await requireAdmin(req(headers));
  return 'status' in r ? r.status : 200;
}

async function writerStatus(headers: Record<string, string>): Promise<number> {
  const r = await requireReadarrWriter(req(headers));
  return r === null ? 200 : r.status;
}

type Creds = () => Promise<Record<string, string>>;
const cookieOf = async (userId: number) => ({
  cookie: `bookkeeprr_session=${(await createSession({ userId, userAgent: null, ipAddress: null })).token}`,
});
const bearerOf = async (userId: number) => ({
  authorization: `Bearer ${(await issueMobileToken(userId)).token}`,
});
const personalKeyOf = async (userId: number) => ({
  authorization: `Bearer ${(await generateApiKey(userId, 'scripts')).plaintext}`,
});
const forwardAuth = (groups: string) => async () => {
  await forwardAuthConfigSetting.set(FWD);
  return { 'x-bookkeeprr-peer': '10.0.0.7', 'remote-user': 'sso-user', 'remote-groups': groups };
};

const CASES: Array<[string, Creds, Creds]> = [
  ['session cookie', () => cookieOf(adminId), () => cookieOf(memberId)],
  ['mobile Bearer', () => bearerOf(adminId), () => bearerOf(memberId)],
  ['personal API key', () => personalKeyOf(adminId), () => personalKeyOf(memberId)],
  ['cookie-less forward-auth', forwardAuth('admins'), forwardAuth('readers')],
];

describe.each(CASES)('%s', (_name, asAdmin, asMember) => {
  it('requireAdmin: admins pass, members get 403', async () => {
    expect(await gateStatus(await asAdmin())).toBe(200);
    expect(await gateStatus(await asMember())).toBe(403);
  });

  it('requireReadarrWriter: admins pass, members get 403', async () => {
    expect(await writerStatus(await asAdmin())).toBe(200);
    expect(await writerStatus(await asMember())).toBe(403);
  });
});

describe('system X-Api-Key', () => {
  it('is refused by native admin routes (not a user) but writes Readarr', async () => {
    expect(await gateStatus({ 'x-api-key': 'system-key' })).toBe(401);
    expect(await writerStatus({ 'x-api-key': 'system-key' })).toBe(200);
    expect(await gateStatus({ 'x-api-key': 'wrong' })).toBe(401);
  });
});

describe('cookie-less forward-auth', () => {
  it('neither gate creates a session per call', async () => {
    const headers = await forwardAuth('admins')();
    expect(await gateStatus(headers)).toBe(200);
    const user = await getUserByUsername('sso-user');
    expect(user).not.toBeNull();
    for (let i = 0; i < 3; i++) {
      expect(await gateStatus(headers)).toBe(200);
      expect(await writerStatus(headers)).toBe(200);
    }
    expect(await listSessionsForUser(user!.id)).toHaveLength(0);
  });
});

describe('disabled users', () => {
  it('a disabled admin is refused', async () => {
    const creds = await personalKeyOf(adminId);
    const { updateUser } = await import('@/server/db/users');
    await updateUser(adminId, { disabled: true });
    expect(await gateStatus(creds)).toBe(401);
  });
});
