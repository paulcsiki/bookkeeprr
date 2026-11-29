import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { initializeParams, mcpRpc, type McpRpcResult } from '../helpers/mcp';
import { deleteUser, insertUser, updateUser } from '@/server/db/users';
import { generateApiKey } from '@/server/db/api-keys';
import { issueMobileToken } from '@/server/mobile/tokens';
import {
  createGrant,
  issueManualAccessToken,
  registerClient,
  revokeGrant,
  type OauthAccess,
} from '@/server/oauth/store';
import { ALL_TOOLS } from '@/server/mcp/tools';
import { asAnyTool, defineTool } from '@/server/mcp/define-tool';
import { route } from '@/server/mcp/route-ref';
import { getAgentContext } from '@/server/mcp/agent-context';
import { GET as getMcp, DELETE as deleteMcp } from '@/app/api/mcp/route';
import { proxy } from '@/proxy';
import { logger } from '@/server/logger';

const METADATA =
  'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function makeUser(username: string, role: 'admin' | 'user' = 'user') {
  return insertUser({ username, passwordHash: 'x', role, mustChangePassword: false });
}

async function agentToken(userId: number, access: OauthAccess = 'full') {
  const client = await registerClient({
    clientName: 'Test Agent',
    redirectUris: ['http://localhost/cb'],
  });
  const grant = await createGrant({ userId, clientId: client.id, access, days: 30 });
  return { token: await issueManualAccessToken(grant), grant };
}

function toolNames(body: McpRpcResult['body']): string[] {
  return (body.result.tools as Array<{ name: string }>).map((t) => t.name);
}

describe('/api/mcp authentication', () => {
  it('401s without a token and advertises the protected-resource metadata', async () => {
    const r = await mcpRpc(null, 'tools/list');
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ error: 'invalid_token' });
    const www = r.headers.get('www-authenticate') ?? '';
    expect(www).toContain(`Bearer ${METADATA}`);
    expect(www).not.toContain('error=');
  });

  it('401s for an unknown bkm_ token with error="invalid_token"', async () => {
    const r = await mcpRpc('bkm_nope', 'tools/list');
    expect(r.status).toBe(401);
    const www = r.headers.get('www-authenticate') ?? '';
    expect(www).toContain(METADATA);
    expect(www).toContain('error="invalid_token"');
  });

  it('rejects personal API keys, mobile tokens, X-Api-Key and cookies', async () => {
    const u = await makeUser('alice');
    const key = await generateApiKey(u.id, 'k');
    expect((await mcpRpc(key.plaintext, 'tools/list')).status).toBe(401);
    const mobile = await issueMobileToken(u.id);
    expect((await mcpRpc(mobile.token, 'tools/list')).status).toBe(401);
    expect((await mcpRpc(null, 'tools/list', undefined, { 'x-api-key': 'whatever' })).status).toBe(
      401,
    );
    expect(
      (await mcpRpc(null, 'tools/list', undefined, { cookie: 'bookkeeprr_session=abc' })).status,
    ).toBe(401);
  });

  it('401s for a revoked grant', async () => {
    const u = await makeUser('alice');
    const { token, grant } = await agentToken(u.id);
    expect((await mcpRpc(token, 'tools/list')).status).toBe(200);
    await revokeGrant(grant.id);
    expect((await mcpRpc(token, 'tools/list')).status).toBe(401);
  });

  it('401s for a disabled or deleted user', async () => {
    const u = await makeUser('alice');
    const { token } = await agentToken(u.id);
    await updateUser(u.id, { disabled: true });
    expect((await mcpRpc(token, 'tools/list')).status).toBe(401);

    const b = await makeUser('bob');
    const bt = await agentToken(b.id);
    await deleteUser(b.id);
    expect((await mcpRpc(bt.token, 'tools/list')).status).toBe(401);
  });

  it('GET and DELETE also require the bearer token', async () => {
    const res = await getMcp(new Request('http://localhost:3000/api/mcp'));
    expect(res.status).toBe(401);
    const del = await deleteMcp(new Request('http://localhost:3000/api/mcp', { method: 'DELETE' }));
    expect(del.status).toBe(401);
  });

  it('does not accept bkm_ tokens on the rest of the API', async () => {
    const u = await makeUser('alice', 'admin');
    const { token } = await agentToken(u.id);
    const res = await proxy(
      new NextRequest(new URL('http://localhost:3000/api/series'), {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(res.status).toBe(401);
  });
});

describe('/api/mcp protocol', () => {
  it('initializes with the bookkeeprr server info and instructions', async () => {
    const u = await makeUser('alice');
    const { token } = await agentToken(u.id);
    const r = await mcpRpc(token, 'initialize', initializeParams());
    expect(r.status).toBe(200);
    expect(r.body.result.serverInfo.name).toBe('bookkeeprr');
    expect(r.body.result.serverInfo.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(r.body.result.instructions).toMatch(/audiobook/);
  });

  it('lists whoami with read-only annotations', async () => {
    const u = await makeUser('alice');
    const { token } = await agentToken(u.id);
    const r = await mcpRpc(token, 'tools/list');
    expect(r.status).toBe(200);
    const whoami = r.body.result.tools.find((t: { name: string }) => t.name === 'whoami');
    expect(whoami).toBeDefined();
    expect(whoami.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
  });

  it('whoami returns the user, access, client and grant expiry', async () => {
    const u = await makeUser('alice');
    const { token, grant } = await agentToken(u.id, 'read');
    const r = await mcpRpc(token, 'tools/call', { name: 'whoami', arguments: {} });
    expect(r.status).toBe(200);
    expect(r.body.result.isError).toBeFalsy();
    const out = JSON.parse(r.body.result.content[0].text);
    expect(out).toEqual({
      username: 'alice',
      role: 'user',
      access: 'read',
      clientName: 'Test Agent',
      grantExpiresAt: grant.expiresAt.toISOString(),
    });
  });

  it('turns an unexpected tool exception into an isError result', async () => {
    const u = await makeUser('alice');
    const { token } = await agentToken(u.id);
    const boom = defineTool({
      name: 'test_boom',
      title: 'Boom',
      description: 'throws',
      input: z.object({}),
      routes: [],
      run: async () => {
        throw new Error('secret internal detail');
      },
    });
    ALL_TOOLS.push(asAnyTool(boom));
    const logged = vi.spyOn(logger(), 'error').mockImplementation(() => undefined);
    try {
      const r = await mcpRpc(token, 'tools/call', { name: 'test_boom', arguments: {} });
      expect(r.status).toBe(200);
      expect(r.body.result.isError).toBe(true);
      expect(JSON.stringify(r.body)).not.toContain('secret internal detail');
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
      ALL_TOOLS.pop();
    }
  });

  it('runs tools inside the agent context', async () => {
    const u = await makeUser('alice');
    const { token, grant } = await agentToken(u.id);
    let seen: unknown = null;
    const probe = defineTool({
      name: 'test_probe',
      title: 'Probe',
      description: 'reads the agent context',
      input: z.object({}),
      routes: [],
      run: async () => {
        seen = getAgentContext();
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    });
    ALL_TOOLS.push(asAnyTool(probe));
    try {
      await mcpRpc(token, 'tools/call', { name: 'test_probe', arguments: {} });
    } finally {
      ALL_TOOLS.pop();
    }
    expect(seen).toMatchObject({
      userId: u.id,
      role: 'user',
      username: 'alice',
      grantId: grant.id,
      access: 'full',
      clientName: 'Test Agent',
      publicOrigin: 'http://localhost:3000',
    });
  });
});

describe('/api/mcp tool visibility', () => {
  const adminWrite = defineTool({
    name: 'test_admin_write',
    title: 'Admin write',
    description: 'fake admin-only write tool',
    input: z.object({}),
    routes: [route('POST', '/api/test-admin-write', () => new Response(null))],
    adminOnly: true,
    run: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
  });

  beforeEach(() => {
    ALL_TOOLS.push(asAnyTool(adminWrite));
  });
  afterEach(() => {
    const i = ALL_TOOLS.indexOf(asAnyTool(adminWrite));
    if (i >= 0) ALL_TOOLS.splice(i, 1);
  });

  it('hides admin-only tools from a user-role agent', async () => {
    const u = await makeUser('alice', 'user');
    const { token } = await agentToken(u.id);
    expect(toolNames((await mcpRpc(token, 'tools/list')).body)).not.toContain('test_admin_write');
  });

  it('hides write tools from a read grant even for an admin', async () => {
    const a = await makeUser('root', 'admin');
    const { token } = await agentToken(a.id, 'read');
    const names = toolNames((await mcpRpc(token, 'tools/list')).body);
    expect(names).not.toContain('test_admin_write');
    expect(names).toContain('whoami');
  });

  it('shows them to an admin full grant, and hides them again after demotion', async () => {
    const a = await makeUser('root', 'admin');
    const { token } = await agentToken(a.id, 'full');
    expect(toolNames((await mcpRpc(token, 'tools/list')).body)).toContain('test_admin_write');
    await updateUser(a.id, { role: 'user' });
    expect(toolNames((await mcpRpc(token, 'tools/list')).body)).not.toContain('test_admin_write');
  });

  it('refuses to call a hidden tool', async () => {
    const u = await makeUser('alice', 'user');
    const { token } = await agentToken(u.id);
    const r = await mcpRpc(token, 'tools/call', { name: 'test_admin_write', arguments: {} });
    const failed = r.body.error !== undefined || r.body.result?.isError === true;
    expect(failed).toBe(true);
  });
});
