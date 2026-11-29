import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { mcpRpc } from '../helpers/mcp';
import { insertUser } from '@/server/db/users';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { generateApiKey } from '@/server/db/api-keys';
import { issueMobileToken } from '@/server/mobile/tokens';
import {
  createGrant,
  issueManualAccessToken,
  registerClient,
  revokeGrant,
} from '@/server/oauth/store';
import { runAsAgent, type AgentContext } from '@/server/mcp/agent-context';
import { GET as listAgents } from '@/app/api/auth/me/agents/route';
import { DELETE as deleteAgent } from '@/app/api/auth/me/agents/[id]/route';
import { POST as manualToken } from '@/app/api/auth/me/agents/manual-token/route';
import { GET as setupInfo } from '@/app/api/mcp/setup-info/route';
import { OPTIONS as mcpOptions } from '@/app/api/mcp/route';
import { buildSetupSnippets } from '@/server/mcp/setup-snippets';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function makeUser(username: string) {
  return insertUser({ username, passwordHash: 'x', role: 'user', mustChangePassword: false });
}
async function bearer(userId: number) {
  return { authorization: `Bearer ${(await issueMobileToken(userId)).token}` };
}
async function grantFor(userId: number, name: string, days: 7 | 30 | 90 = 30) {
  const client = await registerClient({ clientName: name, redirectUris: ['http://localhost/cb'] });
  return createGrant({ userId, clientId: client.id, access: 'read', days });
}
function req(
  url: string,
  headers: Record<string, string>,
  init: { method?: string; body?: string } = {},
) {
  return new NextRequest(`http://localhost:3000${url}`, { ...init, headers });
}
const ctx = (id: number): { params: Promise<{ id: string }> } => ({
  params: Promise.resolve({ id: String(id) }),
});

describe('agents API', () => {
  it('lists active grants via mobile bearer and omits revoked/expired', async () => {
    const u = await makeUser('alice');
    const g = await grantFor(u.id, 'Claude');
    const revoked = await grantFor(u.id, 'Gone');
    await revokeGrant(revoked.id);
    const old = await grantFor(u.id, 'Old');
    const { getDb } = await import('@/server/db/client');
    const { oauthGrants } = await import('@/server/db/schema');
    const { eq } = await import('drizzle-orm');
    await getDb()
      .update(oauthGrants)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(oauthGrants.id, old.id));

    const res = await listAgents(req('/api/auth/me/agents', await bearer(u.id)));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.agents).toHaveLength(1);
    expect(body.agents[0]).toMatchObject({
      id: g.id,
      name: 'Claude',
      isManual: false,
      access: 'read',
      expiresAt: g.expiresAt.toISOString(),
      lastUsedAt: null,
    });
  });

  it('401s for the X-Api-Key system actor', async () => {
    await apiKeySetting.set({ key: 'secret-key', createdAt: '2026-05-24T00:00:00Z' });
    const res = await listAgents(req('/api/auth/me/agents', { 'x-api-key': 'secret-key' }));
    expect(res.status).toBe(401);
  });

  it('lets a bkr_ personal key caller list agents', async () => {
    const u = await makeUser('alice');
    await grantFor(u.id, 'Claude');
    const key = await generateApiKey(u.id, 'k');
    const res = await listAgents(
      req('/api/auth/me/agents', { authorization: `Bearer ${key.plaintext}` }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).agents).toHaveLength(1);
  });

  it('records the audit actor for a bearer caller', async () => {
    const u = await makeUser('alice');
    const g = await grantFor(u.id, 'Claude');
    await deleteAgent(
      req(`/api/auth/me/agents/${g.id}`, await bearer(u.id), { method: 'DELETE' }),
      ctx(g.id),
    );
    const { getDb } = await import('@/server/db/client');
    const { auditEvents } = await import('@/server/db/schema');
    const rows = await getDb().select().from(auditEvents);
    const ev = rows.find((r) => r.action === 'oauth.revoke');
    expect(ev?.actorUsername).toBe('alice');
  });

  it('401s without credentials', async () => {
    expect((await listAgents(req('/api/auth/me/agents', {}))).status).toBe(401);
  });

  it('delete: 204 for own grant, 404 for someone else', async () => {
    const a = await makeUser('alice');
    const b = await makeUser('bob');
    const g = await grantFor(a.id, 'Claude');
    const url = `/api/auth/me/agents/${g.id}`;
    const other = await deleteAgent(req(url, await bearer(b.id), { method: 'DELETE' }), ctx(g.id));
    expect(other.status).toBe(404);
    const own = await deleteAgent(req(url, await bearer(a.id), { method: 'DELETE' }), ctx(g.id));
    expect(own.status).toBe(204);
    const res = await listAgents(req('/api/auth/me/agents', await bearer(a.id)));
    expect((await res.json()).agents).toHaveLength(0);
  });

  it('manual token (90 days) authenticates /api/mcp and expires in 90 days', async () => {
    const u = await makeUser('alice');
    const before = Date.now();
    const res = await manualToken(
      req('/api/auth/me/agents/manual-token', await bearer(u.id), {
        method: 'POST',
        body: JSON.stringify({ name: 'Headless box', days: 90, access: 'full' }),
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.token).toMatch(/^bkm_/);
    const exp = new Date(body.expiresAt).getTime();
    expect(Math.abs(exp - (before + 90 * 86_400_000))).toBeLessThan(10_000);
    expect((await mcpRpc(body.token, 'tools/list')).status).toBe(200);

    const list = await listAgents(req('/api/auth/me/agents', await bearer(u.id)));
    const agents = (await list.json()).agents;
    expect(agents[0]).toMatchObject({ name: 'Headless box', isManual: true, access: 'full' });
  });

  it('manual token rejects days 120 with 422', async () => {
    const u = await makeUser('alice');
    const res = await manualToken(
      req('/api/auth/me/agents/manual-token', await bearer(u.id), {
        method: 'POST',
        body: JSON.stringify({ name: 'x', days: 120, access: 'full' }),
      }),
    );
    expect(res.status).toBe(422);
  });

  it('manual token is refused (403) for a personal API key', async () => {
    const u = await makeUser('alice');
    const key = await generateApiKey(u.id, 'leaked');
    const res = await manualToken(
      req(
        '/api/auth/me/agents/manual-token',
        { authorization: `Bearer ${key.plaintext}` },
        { method: 'POST', body: JSON.stringify({ name: 'x', days: 7, access: 'read' }) },
      ),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toMatch(/API key/);
  });

  it('manual token is refused (403) under agent context', async () => {
    const u = await makeUser('alice');
    const headers = await bearer(u.id);
    const agent: AgentContext = {
      userId: u.id,
      role: 'user',
      username: 'alice',
      grantId: 1,
      access: 'full',
      clientName: 'Agent',
      publicOrigin: 'http://localhost:3000',
    };
    const res = await runAsAgent(agent, () =>
      manualToken(
        req('/api/auth/me/agents/manual-token', headers, {
          method: 'POST',
          body: JSON.stringify({ name: 'x', days: 7, access: 'read' }),
        }),
      ),
    );
    expect(res.status).toBe(403);
  });
});

describe('setup info', () => {
  it('uses the Public URL setting for mcpUrl and includes it in all five clients', async () => {
    const u = await makeUser('alice');
    const { publicUrlSetting } = await import('@/server/db/settings/public-url');
    await publicUrlSetting.set({ url: 'https://books.example.com' });
    const res = await setupInfo(req('/api/mcp/setup-info', await bearer(u.id)));
    const body = await res.json();
    expect(body.mcpUrl).toBe('https://books.example.com/api/mcp');
    expect(body.clients.map((c: { id: string }) => c.id)).toEqual([
      'claude-code',
      'claude-ai',
      'codex',
      'openclaw',
      'hermes',
    ]);
    for (const c of body.clients) {
      expect(JSON.stringify(c.steps)).toContain('https://books.example.com/api/mcp');
    }
  });

  it('headless snippets exist for the CLI clients and carry the URL', () => {
    const clients = buildSetupSnippets('https://x/api/mcp');
    for (const id of ['claude-code', 'codex', 'openclaw', 'hermes']) {
      const c = clients.find((x) => x.id === id)!;
      expect(JSON.stringify(c.headless)).toContain('https://x/api/mcp');
    }
  });
});

describe('/api/mcp CORS', () => {
  it('answers the preflight', () => {
    const res = mcpOptions();
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, POST, DELETE, OPTIONS');
    expect(res.headers.get('access-control-allow-headers')).toContain('mcp-protocol-version');
  });

  it('exposes WWW-Authenticate on the 401', async () => {
    const r = await mcpRpc(null, 'tools/list');
    expect(r.status).toBe(401);
    expect(r.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('agent tools', () => {
  it('list_agents and revoke_agent work end to end', async () => {
    const u = await makeUser('alice');
    const client = await registerClient({ clientName: 'Me', redirectUris: [] });
    const g = await createGrant({ userId: u.id, clientId: client.id, access: 'full', days: 30 });
    const token = await issueManualAccessToken(g);
    const other = await grantFor(u.id, 'Other');

    const list = await mcpRpc(token, 'tools/call', { name: 'list_agents', arguments: {} });
    expect(list.body.result.structuredContent.agents).toHaveLength(2);

    const rev = await mcpRpc(token, 'tools/call', {
      name: 'revoke_agent',
      arguments: { id: other.id },
    });
    expect(rev.body.result.isError).toBeFalsy();
    const after = await mcpRpc(token, 'tools/call', { name: 'list_agents', arguments: {} });
    expect(after.body.result.structuredContent.agents).toHaveLength(1);
  });

  it("revoke_agent on another user's grant is a not-found tool error", async () => {
    const a = await makeUser('alice');
    const b = await makeUser('bob');
    const client = await registerClient({ clientName: 'Me', redirectUris: [] });
    const g = await createGrant({ userId: a.id, clientId: client.id, access: 'full', days: 30 });
    const token = await issueManualAccessToken(g);
    const bobs = await grantFor(b.id, 'Bobs');
    const r = await mcpRpc(token, 'tools/call', {
      name: 'revoke_agent',
      arguments: { id: bobs.id },
    });
    expect(r.body.result.isError).toBe(true);
    expect(JSON.stringify(r.body.result)).toMatch(/not found/i);
  });
});
