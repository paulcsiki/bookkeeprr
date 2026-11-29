import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { registerClient } from '@/server/oauth/store';
import { GET } from '@/app/api/oauth/authorize/request/route';
import { POST } from '@/app/api/oauth/authorize/decision/route';
import { buildRedirect } from '@/server/oauth/authorize';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

const REDIRECT = 'https://agent.example/cb';
const CHALLENGE = 'a'.repeat(43);

async function setup(opts: { mustChangePassword?: boolean } = {}) {
  const user = await insertUser({
    username: 'alice',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: opts.mustChangePassword ?? false,
  });
  const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  const client = await registerClient({
    clientName: 'Test Agent',
    redirectUris: [REDIRECT],
    clientUri: 'https://agent.example',
  });
  return { user, cookie: `bookkeeprr_session=${s.token}`, client };
}

function qs(clientId: string, over: Record<string, string> = {}): string {
  return new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'st8',
    scope: 'read write',
    resource: 'http://test/api/mcp',
    ...over,
  }).toString();
}

function getReq(clientId: string, cookie: string | null, over: Record<string, string> = {}) {
  return GET(
    new Request(`http://test/api/oauth/authorize/request?${qs(clientId, over)}`, {
      headers: { host: 'test', ...(cookie ? { cookie } : {}) },
    }),
  );
}

function body(clientId: string, over: Record<string, unknown> = {}) {
  return {
    clientId,
    redirectUri: REDIRECT,
    responseType: 'code',
    codeChallenge: CHALLENGE,
    codeChallengeMethod: 'S256',
    state: 'st8',
    scope: 'read write',
    resource: 'http://test/api/mcp',
    decision: 'approve',
    days: 30,
    access: 'full',
    ...over,
  };
}

function post(b: unknown, headers: Record<string, string>): Promise<Response> {
  return POST(
    new Request('http://test/api/oauth/authorize/decision', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'test', ...headers },
      body: JSON.stringify(b),
    }),
  );
}

describe('GET /api/oauth/authorize/request', () => {
  it('returns client info and full access for read write', async () => {
    const { client, cookie } = await setup();
    const res = await getReq(client.clientId, cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      client: {
        name: 'Test Agent',
        redirectHost: 'agent.example',
        clientUri: 'https://agent.example',
      },
      requestedAccess: 'full',
      user: { username: 'alice', role: 'user' },
      durations: [7, 30, 90],
    });
  });

  it('requests read access for scope read', async () => {
    const { client, cookie } = await setup();
    const res = await getReq(client.clientId, cookie, { scope: 'read' });
    expect((await res.json()).requestedAccess).toBe('read');
  });

  it('rejects a mismatched redirect_uri as not redirectable', async () => {
    const { client, cookie } = await setup();
    const res = await getReq(client.clientId, cookie, { redirect_uri: 'https://evil.example/cb' });
    expect(res.status).toBe(400);
    const j = await res.json();
    expect(j.error).toBe('invalid_redirect_uri');
    expect(j.redirectable).toBe(false);
  });

  it('rejects an unknown client and a manual client', async () => {
    const { client, cookie } = await setup();
    const r1 = await getReq('cid_nope', cookie);
    expect((await r1.json()).error).toBe('invalid_client');
    const manual = await registerClient({
      clientName: 'M',
      redirectUris: [REDIRECT],
      isManual: true,
    });
    const r2 = await getReq(manual.clientId, cookie);
    expect(r2.status).toBe(400);
    expect((await r2.json()).error).toBe('invalid_client');
    expect(client).toBeTruthy();
  });

  it('rejects code_challenge_method=plain as redirectable', async () => {
    const { client, cookie } = await setup();
    const res = await getReq(client.clientId, cookie, { code_challenge_method: 'plain' });
    expect(res.status).toBe(400);
    const j = await res.json();
    expect(j.error).toBe('invalid_request');
    expect(j.redirectable).toBe(true);
  });

  it('rejects a wrong resource with invalid_target', async () => {
    const { client, cookie } = await setup();
    const res = await getReq(client.clientId, cookie, { resource: 'http://other/api/mcp' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_target');
  });

  it('rejects unsupported response_type and bad scope', async () => {
    const { client, cookie } = await setup();
    const a = await getReq(client.clientId, cookie, { response_type: 'token' });
    expect((await a.json()).error).toBe('unsupported_response_type');
    const b = await getReq(client.clientId, cookie, { scope: 'read admin' });
    expect((await b.json()).error).toBe('invalid_scope');
  });

  it('401 without a session', async () => {
    const { client } = await setup();
    expect((await getReq(client.clientId, null)).status).toBe(401);
  });

  it('401 for bearer-only credentials', async () => {
    const { client } = await setup();
    const res = await GET(
      new Request(`http://test/api/oauth/authorize/request?${qs(client.clientId)}`, {
        headers: { host: 'test', authorization: 'Bearer bkr_abc' },
      }),
    );
    expect(res.status).toBe(401);
  });

  it('403 must_change_password', async () => {
    const { client, cookie } = await setup({ mustChangePassword: true });
    const res = await getReq(client.clientId, cookie);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('must_change_password');
  });
});

describe('POST /api/oauth/authorize/decision', () => {
  it('approve returns a redirect with code, state and iss', async () => {
    const { client, cookie } = await setup();
    const res = await post(body(client.clientId), { cookie, origin: 'http://test' });
    expect(res.status).toBe(200);
    const url = new URL((await res.json()).redirectTo);
    expect(url.origin + url.pathname).toBe(REDIRECT);
    expect(url.searchParams.get('code')).toMatch(/^code_/);
    expect(url.searchParams.get('state')).toBe('st8');
    expect(url.searchParams.get('iss')).toBe('http://test');
  });

  it('rejects days outside 7/30/90 with 422', async () => {
    const { client, cookie } = await setup();
    const res = await post(body(client.clientId, { days: 45 }), { cookie, origin: 'http://test' });
    expect(res.status).toBe(422);
  });

  it('rejects an invalid access with 422', async () => {
    const { client, cookie } = await setup();
    const res = await post(body(client.clientId, { access: 'admin' }), {
      cookie,
      origin: 'http://test',
    });
    expect(res.status).toBe(422);
  });

  it('403 for a missing or foreign Origin', async () => {
    const { client, cookie } = await setup();
    expect((await post(body(client.clientId), { cookie })).status).toBe(403);
    expect(
      (await post(body(client.clientId), { cookie, origin: 'http://evil.example' })).status,
    ).toBe(403);
  });

  it('deny redirects with access_denied and state', async () => {
    const { client, cookie } = await setup();
    const res = await post(body(client.clientId, { decision: 'deny' }), {
      cookie,
      origin: 'http://test',
    });
    expect(res.status).toBe(200);
    const url = new URL((await res.json()).redirectTo);
    expect(url.searchParams.get('error')).toBe('access_denied');
    expect(url.searchParams.get('state')).toBe('st8');
    expect(url.searchParams.get('code')).toBeNull();
  });

  it('re-validates params (400 on bad redirect_uri)', async () => {
    const { client, cookie } = await setup();
    const res = await post(body(client.clientId, { redirectUri: 'https://evil.example/cb' }), {
      cookie,
      origin: 'http://test',
    });
    expect(res.status).toBe(400);
  });

  it('401 for bearer or API key without a cookie', async () => {
    const { client } = await setup();
    for (const authorization of ['Bearer mobile-token', 'Bearer bkr_key']) {
      const res = await post(body(client.clientId), { authorization, origin: 'http://test' });
      expect(res.status).toBe(401);
    }
  });

  it('403 must_change_password', async () => {
    const { client, cookie } = await setup({ mustChangePassword: true });
    const res = await post(body(client.clientId), { cookie, origin: 'http://test' });
    expect(res.status).toBe(403);
  });
});

describe('buildRedirect', () => {
  it('appends params and drops nulls', () => {
    expect(buildRedirect('https://a/cb?x=1', { code: 'c', state: null })).toBe(
      'https://a/cb?x=1&code=c',
    );
  });
});
