/**
 * Who can sign in is decided by the admin's own sign-in, never by a delegated
 * credential: a personal API key or an AI agent gets 403 on every
 * state-changing OIDC route.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { PATCH } from '@/app/api/auth/oidc/config/route';
import { POST as testPOST } from '@/app/api/auth/oidc/test/route';
import { oidcConfigSetting } from '@/server/db/settings/oidc';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { generateApiKey } from '@/server/db/api-keys';
import { runAsAgent } from '@/server/mcp/agent-context';
import { expectShape } from '../../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
let adminId: number;
let cookie: string;
let key: string;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const admin = await insertUser({
    username: 'admin',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
  adminId = admin.id;
  cookie = `bookkeeprr_session=${(await createSession({ userId: admin.id, userAgent: null, ipAddress: null })).token}`;
  key = (await generateApiKey(admin.id, 'ops')).plaintext;
});
afterEach(() => h.cleanup());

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

function patchReq(headers: Record<string, string>, body: unknown): Request {
  return new Request('http://localhost/api/auth/oidc/config', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}
function testReq(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/auth/oidc/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ issuer: 'https://idp.example.com/', clientId: 'cid' }),
  });
}

describe('PATCH /api/auth/oidc/config with delegated credentials', () => {
  it('403 for a personal API key; nothing changes', async () => {
    const res = await PATCH(
      patchReq({ authorization: `Bearer ${key}` }, { localLoginDisabled: true, buttonLabel: 'X' }),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'PATCH /api/auth/oidc/config (403)');
    expect((await oidcConfigSetting.get()).buttonLabel).not.toBe('X');
  });

  it('403 for an AI agent', async () => {
    const res = await asAgent(() => PATCH(patchReq({}, { buttonLabel: 'X' })));
    expect(res.status).toBe(403);
    expect((await oidcConfigSetting.get()).buttonLabel).not.toBe('X');
  });

  it('200 for the admin session cookie', async () => {
    const res = await PATCH(patchReq({ cookie }, { buttonLabel: 'X' }));
    expect(res.status).toBe(200);
    expect((await oidcConfigSetting.get()).buttonLabel).toBe('X');
  });
});

describe('POST /api/auth/oidc/test with delegated credentials', () => {
  it('403 for a personal API key and for an AI agent', async () => {
    expect((await testPOST(testReq({ authorization: `Bearer ${key}` }))).status).toBe(403);
    expect((await asAgent(() => testPOST(testReq({})))).status).toBe(403);
  });

  it('the admin session cookie gets through the gate', async () => {
    // No stored secret: the probe answers 400, past the credential gate.
    const res = await testPOST(testReq({ cookie }));
    expect(res.status).toBe(400);
  });
});
