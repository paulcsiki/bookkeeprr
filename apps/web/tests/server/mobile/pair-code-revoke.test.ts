import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { POST as MINT } from '@/app/api/mobile/pair-code/route';
import { POST as STATUS } from '@/app/api/mobile/pair-code/status/route';
import { POST as REVOKE } from '@/app/api/mobile/pair-code/revoke/route';
import { POST as EXCHANGE } from '@/app/api/mobile/exchange/route';
import { queryAuditEvents } from '@/server/db/audit';
import { runAsAgent } from '@/server/mcp/agent-context';
import { issueMobileToken } from '@/server/mobile/tokens';
import { resetPairStatusForTests } from '@/server/mobile/pair-status';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  resetPairStatusForTests();
});
afterEach(() => h.cleanup());

async function makeUser(username: string) {
  const user = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  const session = await createSession({ userId: user.id, userAgent: 'Browser', ipAddress: null });
  return { userId: user.id, cookie: `bookkeeprr_session=${session.token}` };
}

function post(path: string, cookie: string | null, body: unknown, extra: HeadersInit = {}) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(extra as Record<string, string>),
  };
  if (cookie !== null) headers.cookie = cookie;
  return withCookiesShim(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

async function mint(cookie: string): Promise<string> {
  const res = await MINT(post('/api/mobile/pair-code', cookie, {}));
  return ((await res.json()) as { code: string }).code;
}
const revoke = (cookie: string | null, code: unknown, extra?: HeadersInit) =>
  REVOKE(post('/api/mobile/pair-code/revoke', cookie, { code }, extra));
async function statusOf(cookie: string, code: string): Promise<string> {
  const res = await STATUS(post('/api/mobile/pair-code/status', cookie, { code }));
  return ((await res.json()) as { status: string }).status;
}
const exchange = (code: string) =>
  EXCHANGE(post('/api/mobile/exchange', null, { exchange_code: code }));
async function revokeEvents() {
  return (await queryAuditEvents({ action: 'mobile.pair_code_revoke' }, { limit: 50, offset: 0 }))
    .rows;
}

describe('POST /api/mobile/pair-code/revoke', () => {
  it('deletes the caller unredeemed code: status reads expired, exchange 401s', async () => {
    const { cookie } = await makeUser('ann');
    const code = await mint(cookie);
    expect(await statusOf(cookie, code)).toBe('pending');
    const res = await revoke(cookie, code);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await statusOf(cookie, code)).toBe('expired');
    const ex = await exchange(code);
    expect(ex.status).toBe(401);
    expect(((await ex.json()) as { error: string }).error).toBe('invalid_or_expired_code');
  });

  it('writes one audit row that never contains the code, only when a code was deleted', async () => {
    const { cookie } = await makeUser('bob');
    const code = await mint(cookie);
    await revoke(cookie, code);
    await revoke(cookie, code);
    await revoke(cookie, 'unknown-code');
    const rows = await revokeEvents();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toContain(code);
  });

  it('answers 200 and changes nothing for a foreign code', async () => {
    const a = await makeUser('carol');
    const b = await makeUser('dave');
    const code = await mint(a.cookie);
    const res = await revoke(b.cookie, code);
    expect(res.status).toBe(200);
    expect(await statusOf(a.cookie, code)).toBe('pending');
    expect(await revokeEvents()).toHaveLength(0);
  });

  it('answers 200 for a redeemed code and leaves the phone signed in', async () => {
    const { cookie } = await makeUser('erin');
    const code = await mint(cookie);
    expect((await exchange(code)).status).toBe(200);
    const res = await revoke(cookie, code);
    expect(res.status).toBe(200);
    expect(await statusOf(cookie, code)).toBe('done');
    expect(await revokeEvents()).toHaveLength(0);
  });

  it('accepts a mobile Bearer token', async () => {
    const { userId, cookie } = await makeUser('fay');
    const code = await mint(cookie);
    const { token } = await issueMobileToken(userId);
    const res = await revoke(null, code, { authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(await statusOf(cookie, code)).toBe('expired');
  });

  it('400s a missing or oversized code', async () => {
    const { cookie } = await makeUser('gus');
    expect((await REVOKE(post('/api/mobile/pair-code/revoke', cookie, {}))).status).toBe(400);
    expect((await revoke(cookie, 'x'.repeat(513))).status).toBe(400);
    expect((await REVOKE(post('/api/mobile/pair-code/revoke', cookie, '{bad'))).status).toBe(400);
  });

  it('401s without credentials and for a disabled user', async () => {
    expect((await revoke(null, 'x')).status).toBe(401);
    const { userId, cookie } = await makeUser('hal');
    await updateUser(userId, { disabled: true });
    expect((await revoke(cookie, 'x')).status).toBe(401);
  });

  it('403s for AI agents', async () => {
    const { userId, cookie } = await makeUser('ivy');
    const code = await mint(cookie);
    const res = await runAsAgent(
      {
        userId,
        role: 'user',
        username: 'ivy',
        grantId: 1,
        access: 'full',
        clientName: 'Agent',
        publicOrigin: 'http://localhost:3000',
      },
      () => revoke(cookie, code),
    );
    expect(res.status).toBe(403);
    expect(await statusOf(cookie, code)).toBe('pending');
  });
});
