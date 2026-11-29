import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { initializeParams, mcpRpc } from '../helpers/mcp';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { GET as protectedResourceMetadata } from '@/app/api/oauth/metadata/protected-resource/route';
import { GET as authorizationServerMetadata } from '@/app/api/oauth/metadata/authorization-server/route';
import { POST as register } from '@/app/api/oauth/register/route';
import { GET as authorizeRequest } from '@/app/api/oauth/authorize/request/route';
import { POST as authorizeDecision } from '@/app/api/oauth/authorize/decision/route';
import { POST as token } from '@/app/api/oauth/token/route';
import { POST as revoke } from '@/app/api/oauth/revoke/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';

const ORIGIN = 'http://localhost:3000';
const REDIRECT = 'http://127.0.0.1:53682/callback';
const PASSWORD = 'correct-horse-battery';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

type Access = 'full' | 'read';
type TokenPair = { access_token: string; refresh_token: string; scope: string };
type Connected = TokenPair & { client_id: string };

const b64url = (b: Buffer) => b.toString('base64url');

async function signIn(username: string): Promise<{ userId: number; cookie: string }> {
  const u = await insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return { userId: u.id, cookie: `bookkeeprr_session=${s.token}` };
}

function form(body: Record<string, string>): Request {
  return new Request(`${ORIGIN}/api/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
}

/**
 * Drives discovery -> registration -> consent -> code exchange through the HTTP
 * route exports only, the way a real MCP client and the consent page would.
 */
async function connectAgent(cookie: string, access: Access, scope: string): Promise<Connected> {
  // 1. Discovery: the resource points at the authorization server.
  const prm = await protectedResourceMetadata(
    new Request(`${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`),
  );
  expect(prm.status).toBe(200);
  const prmBody = await prm.json();
  expect(prmBody.resource).toBe(`${ORIGIN}/api/mcp`);
  const issuer: string = prmBody.authorization_servers[0];

  const asm = await authorizationServerMetadata(
    new Request(`${issuer}/.well-known/oauth-authorization-server`),
  );
  expect(asm.status).toBe(200);
  const meta = await asm.json();
  expect(meta.code_challenge_methods_supported).toEqual(['S256']);
  expect(meta.registration_endpoint).toBe(`${ORIGIN}/api/oauth/register`);

  // 2. Dynamic client registration with a loopback redirect.
  const reg = await register(
    new Request(meta.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Flow Agent',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
      }),
    }),
  );
  expect(reg.status).toBe(201);
  const clientId: string = (await reg.json()).client_id;

  // 3. Authorization request, as the consent page validates it.
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const state = b64url(randomBytes(8));
  const resource = prmBody.resource as string;
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    scope,
    resource,
  });
  const ar = await authorizeRequest(
    new Request(`${ORIGIN}/api/oauth/authorize/request?${q}`, { headers: { cookie } }),
  );
  expect(ar.status).toBe(200);
  const arBody = await ar.json();
  expect(arBody.client.name).toBe('Flow Agent');
  expect(arBody.client.redirectHost).toBe('127.0.0.1:53682');
  expect(arBody.requestedAccess).toBe(scope === 'read' ? 'read' : 'full');

  // 4. The user approves.
  const dec = await authorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize/decision`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({
        clientId,
        redirectUri: REDIRECT,
        responseType: 'code',
        codeChallenge: challenge,
        codeChallengeMethod: 'S256',
        state,
        scope,
        resource,
        decision: 'approve',
        access,
        days: 7,
      }),
    }),
  );
  expect(dec.status).toBe(200);
  const redirectTo = new URL((await dec.json()).redirectTo);
  expect(`${redirectTo.origin}${redirectTo.pathname}`).toBe(REDIRECT);
  expect(redirectTo.searchParams.get('state')).toBe(state);
  expect(redirectTo.searchParams.get('iss')).toBe(ORIGIN);
  const code = redirectTo.searchParams.get('code');
  expect(code).toBeTruthy();

  // 5. Code exchange with the PKCE verifier.
  const tr = await token(
    form({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }),
  );
  expect(tr.status).toBe(200);
  const pair = (await tr.json()) as TokenPair & { token_type: string; expires_in: number };
  expect(pair.token_type).toBe('Bearer');
  expect(pair.access_token).toMatch(/^bkm_/);
  expect(pair.refresh_token).toMatch(/^bkmr_/);
  expect(pair.expires_in).toBeGreaterThan(0);
  expect(pair.expires_in).toBeLessThanOrEqual(3600);

  // A code is single use.
  const replay = await token(
    form({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    }),
  );
  expect(replay.status).toBe(400);

  return { ...pair, client_id: clientId };
}

describe('OAuth -> MCP end to end', () => {
  it('read-only grant: list read tools, call one, refresh, revoke', async () => {
    const { cookie } = await signIn('alice');
    const pair = await connectAgent(cookie, 'read', 'read');
    expect(pair.scope).toBe('read');

    const init = await mcpRpc(pair.access_token, 'initialize', initializeParams());
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('bookkeeprr');

    const list = await mcpRpc(pair.access_token, 'tools/list');
    expect(list.status).toBe(200);
    const tools = list.body.result.tools as Array<{
      name: string;
      annotations?: { readOnlyHint?: boolean };
    }>;
    expect(tools.map((t) => t.name)).toContain('search_library');
    expect(tools.filter((t) => t.annotations?.readOnlyHint !== true)).toEqual([]);

    const search = await mcpRpc(pair.access_token, 'tools/call', {
      name: 'search_library',
      arguments: {},
    });
    expect(search.status).toBe(200);
    expect(search.body.result.isError).toBeFalsy();

    // A write tool is not callable on a read grant.
    const write = await mcpRpc(pair.access_token, 'tools/call', {
      name: 'manage_library_group',
      arguments: { action: 'create', name: 'Nope' },
    });
    expect(write.body.error !== undefined || write.body.result?.isError === true).toBe(true);

    // Refresh rotates the pair; the old access token keeps working until it expires.
    const rr = await token(
      form({
        grant_type: 'refresh_token',
        refresh_token: pair.refresh_token,
        client_id: pair.client_id,
      }),
    );
    expect(rr.status).toBe(200);
    const next = (await rr.json()) as TokenPair;
    expect(next.access_token).toMatch(/^bkm_/);
    expect(next.access_token).not.toBe(pair.access_token);
    expect(next.refresh_token).not.toBe(pair.refresh_token);
    expect(next.scope).toBe('read');
    expect((await mcpRpc(next.access_token, 'tools/list')).status).toBe(200);

    // RFC 7009 revocation kills the grant: every token stops working.
    const rv = await revoke(
      new Request(`${ORIGIN}/api/oauth/revoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: next.refresh_token }).toString(),
      }),
    );
    expect(rv.status).toBe(200);
    const after = await mcpRpc(next.access_token, 'tools/list');
    expect(after.status).toBe(401);
    expect(after.headers.get('www-authenticate')).toContain('error="invalid_token"');
    expect((await mcpRpc(pair.access_token, 'tools/list')).status).toBe(401);
  });

  it('full grant: a write tool succeeds, and a password change disconnects the agent', async () => {
    const { cookie } = await signIn('root');
    const pair = await connectAgent(cookie, 'full', 'read write');
    expect(pair.scope).toBe('read write');

    const created = await mcpRpc(pair.access_token, 'tools/call', {
      name: 'manage_library_group',
      arguments: { action: 'create', name: 'Fantasy' },
    });
    expect(created.status).toBe(200);
    expect(created.body.result.isError).toBeFalsy();
    const listed = await mcpRpc(pair.access_token, 'tools/call', {
      name: 'list_library_groups',
      arguments: {},
    });
    expect(listed.body.result.content[0].text).toContain('Fantasy');

    const cp = await changePassword(
      new Request(`${ORIGIN}/api/auth/change-password`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: PASSWORD, newPassword: 'another-long-passphrase' }),
      }),
    );
    expect(cp.status).toBe(200);

    expect((await mcpRpc(pair.access_token, 'tools/list')).status).toBe(401);
    const rr = await token(
      form({ grant_type: 'refresh_token', refresh_token: pair.refresh_token }),
    );
    expect(rr.status).toBe(400);
  });
});
