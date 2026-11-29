import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { queryAuditEvents } from '@/server/db/audit';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { requireAdmin } from '@/server/auth/require-admin';
import { requireUserId } from '@/server/auth/require-user';
import { auditActor } from '@/server/audit/request';
import { recordAuditEvent } from '@/server/audit/record';
import {
  getAgentContext,
  runAsAgent,
  runOutsideAgent,
  type AgentContext,
} from '@/server/mcp/agent-context';
import { PATCH as patchProfile } from '@/app/api/auth/me/profile/route';
import { GET as getApiKey, PATCH as patchApiKey } from '@/app/api/settings/api-key/route';
import { POST as createPersonalKey } from '@/app/api/auth/me/api-keys/route';
import { POST as mintPairCode } from '@/app/api/mobile/pair-code/route';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { listApiKeysForUser } from '@/server/db/api-keys';
import { GET as getChangelogSeen } from '@/app/api/updates/changelog-seen/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function makeUser(username: string, role: 'admin' | 'user') {
  return insertUser({ username, passwordHash: 'x', role, mustChangePassword: false });
}

function ctxFor(u: { id: number; role: 'admin' | 'user'; username: string }): AgentContext {
  return {
    userId: u.id,
    role: u.role,
    username: u.username,
    grantId: 42,
    access: 'full',
    clientName: 'Test Agent',
    publicOrigin: 'http://localhost:3000',
  };
}

function bareReq(
  url = 'http://localhost/api/x',
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(url, init);
}

describe('agent context', () => {
  it('is null outside runAsAgent and set (and scoped) inside', async () => {
    const u = await makeUser('alice', 'user');
    expect(getAgentContext()).toBeNull();
    const seen = await runAsAgent(ctxFor(u), async () => {
      await Promise.resolve();
      return getAgentContext();
    });
    expect(seen?.userId).toBe(u.id);
    expect(seen?.publicOrigin).toBe('http://localhost:3000');
    expect(getAgentContext()).toBeNull();
  });

  it('authenticateRequest treats the agent as its user; same request outside is unauthenticated', async () => {
    const u = await makeUser('alice', 'user');
    const inside = await runAsAgent(ctxFor(u), () => authenticateRequest(bareReq()));
    expect(inside).toEqual({
      kind: 'authenticated',
      actor: { userId: u.id, role: 'user' },
      credential: 'agent',
    });
    expect(await authenticateRequest(bareReq())).toEqual({ kind: 'unauthenticated' });
    expect(await runAsAgent(ctxFor(u), () => requireUserId(bareReq()))).toBe(u.id);
  });

  it('requireAdmin: 403 for a user agent, { user } for an admin agent', async () => {
    const u = await makeUser('alice', 'user');
    const a = await makeUser('root', 'admin');
    const denied = await runAsAgent(ctxFor(u), () => requireAdmin(bareReq()));
    expect(denied).toEqual({ status: 403, message: 'Forbidden' });
    const ok = await runAsAgent(ctxFor(a), () => requireAdmin(bareReq()));
    expect('user' in ok && ok.user.id).toBe(a.id);
    expect(await requireAdmin(bareReq())).toEqual({ status: 401, message: 'Unauthorized' });
  });

  it('requireAdmin re-reads the user: a demoted admin agent gets 403, a disabled one 401', async () => {
    const a = await makeUser('root', 'admin');
    const ctx = ctxFor(a);
    await updateUser(a.id, { role: 'user' });
    expect(await runAsAgent(ctx, () => requireAdmin(bareReq()))).toEqual({
      status: 403,
      message: 'Forbidden',
    });
    await updateUser(a.id, { role: 'admin', disabled: true });
    expect(await runAsAgent(ctx, () => requireAdmin(bareReq()))).toEqual({
      status: 401,
      message: 'Unauthorized',
    });
  });

  it('auditActor resolves to the agent user', async () => {
    const u = await makeUser('alice', 'user');
    expect(await runAsAgent(ctxFor(u), () => auditActor(bareReq()))).toEqual({
      kind: 'user',
      userId: u.id,
      username: 'alice',
    });
    expect(await auditActor(bareReq())).toEqual({ kind: 'anonymous' });
  });

  it('recordAuditEvent inside the context stamps metadata.agent and grantId', async () => {
    const u = await makeUser('alice', 'user');
    await runAsAgent(ctxFor(u), () =>
      recordAuditEvent({
        actor: { kind: 'user', userId: u.id, username: 'alice' },
        action: 'test.agent',
        metadata: { foo: 1 },
      }),
    );
    await recordAuditEvent({ actor: { kind: 'system' }, action: 'test.plain' });
    const { rows } = await queryAuditEvents({}, { limit: 10, offset: 0 });
    const agentRow = rows.find((r) => r.action === 'test.agent')!;
    expect(JSON.parse(agentRow.metadataJson!)).toEqual({
      foo: 1,
      agent: 'Test Agent',
      grantId: 42,
    });
    const plainRow = rows.find((r) => r.action === 'test.plain')!;
    expect(plainRow.metadataJson).toBeNull();
  });

  it('PATCH /api/auth/me/profile works for an agent with no cookie and keeps working for cookies', async () => {
    const u = await makeUser('alice', 'user');
    const body = (displayName: string) =>
      bareReq('http://localhost/api/auth/me/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName }),
      });
    const res = await runAsAgent(ctxFor(u), () => patchProfile(body('Agent Set')));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: { displayName: string } }).user.displayName).toBe(
      'Agent Set',
    );
    expect((await patchProfile(body('nope'))).status).toBe(401);

    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const cookieRes = await patchProfile(
      bareReq('http://localhost/api/auth/me/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: `bookkeeprr_session=${s.token}` },
        body: JSON.stringify({ displayName: 'Cookie Set' }),
      }),
    );
    expect(cookieRes.status).toBe(200);
  });

  it('GET /api/settings/api-key refuses agents whatever their role (no system key reveal)', async () => {
    const u = await makeUser('alice', 'user');
    const a = await makeUser('root', 'admin');
    expect((await runAsAgent(ctxFor(u), () => getApiKey(bareReq()))).status).toBe(403);
    expect((await runAsAgent(ctxFor(a), () => getApiKey(bareReq()))).status).toBe(403);
  });

  it('GET /api/updates/changelog-seen resolves the agent user', async () => {
    const u = await makeUser('alice', 'user');
    expect((await runAsAgent(ctxFor(u), () => getChangelogSeen(bareReq()))).status).toBe(200);
    expect((await getChangelogSeen(bareReq())).status).toBe(401);
  });

  it('runOutsideAgent drops the context for work launched inside an agent call', async () => {
    const u = await makeUser('alice', 'user');
    let background: Promise<AgentContext | null> | undefined;
    await runAsAgent(ctxFor(u), async () => {
      background = runOutsideAgent(async () => {
        await new Promise((r) => setTimeout(r, 5));
        return getAgentContext();
      });
      expect(getAgentContext()?.userId).toBe(u.id);
    });
    expect(await background).toBeNull();
  });

  it('overlapping agent calls for different users each see their own identity', async () => {
    const a = await makeUser('alice', 'user');
    const b = await makeUser('bob', 'admin');
    const tick = () => new Promise((r) => setTimeout(r, 1));
    const probe = async (expected: number) => {
      const seen: number[] = [];
      for (let i = 0; i < 5; i++) {
        await tick();
        const r = await authenticateRequest(bareReq());
        if (r.kind === 'authenticated' && r.actor !== 'system') seen.push(r.actor.userId);
      }
      return { expected, seen };
    };
    const results = await Promise.all([
      runAsAgent(ctxFor(a), () => probe(a.id)),
      runAsAgent(ctxFor(b), () => probe(b.id)),
      runAsAgent(ctxFor(a), () => probe(a.id)),
    ]);
    for (const { expected, seen } of results) expect(seen).toEqual(Array(5).fill(expected));
  });

  describe('credential minting is refused to agents', () => {
    const json = (url: string, method: string, body: unknown) =>
      bareReq(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    it('POST /api/auth/me/api-keys -> 403', async () => {
      const u = await makeUser('alice', 'user');
      const res = await runAsAgent(ctxFor(u), () =>
        createPersonalKey(json('http://localhost/api/auth/me/api-keys', 'POST', { name: 'k' })),
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ message: 'Not available to AI agents' });
      expect(await listApiKeysForUser(u.id)).toHaveLength(0);
    });

    it('POST /api/mobile/pair-code -> 403', async () => {
      const u = await makeUser('alice', 'user');
      const res = await runAsAgent(ctxFor(u), () =>
        mintPairCode(json('http://localhost/api/mobile/pair-code', 'POST', {})),
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ message: 'Not available to AI agents' });
    });

    it('PATCH /api/settings/api-key -> 403 even for an admin agent', async () => {
      const a = await makeUser('root', 'admin');
      const res = await runAsAgent(ctxFor(a), () =>
        patchApiKey(json('http://localhost/api/settings/api-key', 'PATCH', { action: 'generate' })),
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ message: 'Not available to AI agents' });
      expect((await apiKeySetting.get()).key ?? null).toBeNull();
    });
  });
});
