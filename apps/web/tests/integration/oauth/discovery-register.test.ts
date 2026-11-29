import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetRateLimits } from '@/server/oauth/rate-limit';
import { OPTIONS as registerOptions } from '@/app/api/oauth/register/route';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { GET as getAs } from '@/app/api/oauth/metadata/authorization-server/route';
import { GET as getPr } from '@/app/api/oauth/metadata/protected-resource/route';
import { POST as register } from '@/app/api/oauth/register/route';
import { getClientByClientId } from '@/server/oauth/store';
import { validateRegistrationRedirectUri } from '@/server/oauth/redirect-uri';

let h: SeedHandle;
beforeEach(async () => {
  resetRateLimits();
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

const fwd = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'books.example.com' };

function reg(body: unknown, ip = '203.0.113.7', xff?: string): Promise<Response> {
  return register(
    new Request('http://test/api/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-bookkeeprr-peer': xff ?? ip },
      body: JSON.stringify(body),
    }),
  );
}

describe('discovery metadata', () => {
  it('serves authorization server metadata with the resolved origin', async () => {
    const res = await getAs(new Request('http://test/x', { headers: fwd }));
    expect(res.status).toBe(200);
    const j = (await res.json()) as Record<string, unknown>;
    expect(j).toEqual({
      issuer: 'https://books.example.com',
      authorization_endpoint: 'https://books.example.com/oauth/authorize',
      token_endpoint: 'https://books.example.com/api/oauth/token',
      registration_endpoint: 'https://books.example.com/api/oauth/register',
      revocation_endpoint: 'https://books.example.com/api/oauth/revoke',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['read', 'write'],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('serves protected resource metadata', async () => {
    const res = await getPr(new Request('http://test/x', { headers: fwd }));
    expect(await res.json()).toEqual({
      resource: 'https://books.example.com/api/mcp',
      authorization_servers: ['https://books.example.com'],
      scopes_supported: ['read', 'write'],
      bearer_methods_supported: ['header'],
      resource_name: 'bookkeeprr',
    });
  });
});

describe('redirect uri validation', () => {
  it.each([
    'http://127.0.0.1:33418/callback',
    'http://localhost:3000/cb',
    'http://[::1]:8080/cb',
    'https://claude.ai/api/mcp/auth_callback',
    'cursor://anysphere/cb',
  ])('accepts %s', (u) => expect(validateRegistrationRedirectUri(u)).toBe(true));

  it.each([
    'http://localhost.evil.com/cb',
    'http://example.com/cb',
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    'blob:https://x/uuid',
    'about:blank',
    'https://x/cb#frag',
    'not a uri',
    '',
  ])('rejects %s', (u) => expect(validateRegistrationRedirectUri(u)).toBe(false));
});

describe('POST /api/oauth/register', () => {
  it('registers a public client and returns no secret', async () => {
    const res = await reg({
      client_name: 'My Agent',
      redirect_uris: ['http://127.0.0.1:33418/callback', 'cursor://anysphere/cb'],
    });
    expect(res.status).toBe(201);
    const j = (await res.json()) as Record<string, unknown>;
    expect(j.client_name).toBe('My Agent');
    expect(j.redirect_uris).toEqual(['http://127.0.0.1:33418/callback', 'cursor://anysphere/cb']);
    expect(j.grant_types).toEqual(['authorization_code', 'refresh_token']);
    expect(j.response_types).toEqual(['code']);
    expect(j.token_endpoint_auth_method).toBe('none');
    expect(typeof j.client_id_issued_at).toBe('number');
    expect(j).not.toHaveProperty('client_secret');
    const row = await getClientByClientId(j.client_id as string);
    expect(row?.clientName).toBe('My Agent');
  });

  it('defaults the name and trims it to 100 chars', async () => {
    const a = (await (await reg({ redirect_uris: ['https://claude.ai/cb'] })).json()) as {
      client_name: string;
    };
    expect(a.client_name).toBe('Unnamed agent');
    const b = (await (
      await reg({ client_name: 'x'.repeat(150), redirect_uris: ['https://claude.ai/cb'] })
    ).json()) as { client_name: string };
    expect(b.client_name).toHaveLength(100);
  });

  it.each([
    'http://localhost.evil.com/cb',
    'http://example.com/cb',
    'javascript:alert(1)',
    'https://x/cb#frag',
  ])('rejects redirect uri %s', async (u) => {
    const res = await reg({ redirect_uris: [u] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid_redirect_uri');
  });

  it('rejects an empty redirect list', async () => {
    const res = await reg({ redirect_uris: [] });
    expect(res.status).toBe(400);
  });

  it('rejects a confidential auth method', async () => {
    const res = await reg({
      redirect_uris: ['https://claude.ai/cb'],
      token_endpoint_auth_method: 'client_secret_basic',
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid_client_metadata');
  });

  it('rate limits the 21st registration per IP', async () => {
    for (let i = 0; i < 20; i++) {
      const r = await reg({ redirect_uris: ['https://claude.ai/cb'] }, '198.51.100.9');
      expect(r.status).toBe(201);
    }
    const r = await reg({ redirect_uris: ['https://claude.ai/cb'] }, '198.51.100.9');
    expect(r.status).toBe(429);
    const other = await reg({ redirect_uris: ['https://claude.ai/cb'] }, '198.51.100.10');
    expect(other.status).toBe(201);
  });

  it('keys the limit on the rightmost XFF entry, not a client-spoofed leftmost', async () => {
    for (let i = 0; i < 20; i++) {
      const r = await reg(
        { redirect_uris: ['https://claude.ai/cb'] },
        '',
        `10.0.0.${i}, 192.0.2.1`,
      );
      expect(r.status).toBe(201);
    }
    const r = await reg({ redirect_uris: ['https://claude.ai/cb'] }, '', '10.9.9.9, 192.0.2.1');
    expect(r.status).toBe(429);
  });

  it('enforces a global ceiling of 200 per hour across IPs', async () => {
    for (let i = 0; i < 200; i++) {
      const r = await reg(
        { redirect_uris: ['https://claude.ai/cb'] },
        `198.18.${Math.floor(i / 250)}.${i % 250}`,
      );
      expect(r.status).toBe(201);
    }
    const r = await reg({ redirect_uris: ['https://claude.ai/cb'] }, '203.0.113.200');
    expect(r.status).toBe(429);
  });

  it('rejects non-https client_uri/logo_uri and oversize redirect uris', async () => {
    for (const extra of [
      { client_uri: 'http://x.example/' },
      { logo_uri: 'javascript:alert(1)' },
      { redirect_uris: ['https://claude.ai/' + 'a'.repeat(2100)] },
    ]) {
      const res = await reg({ redirect_uris: ['https://claude.ai/cb'], ...extra });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('invalid_client_metadata');
    }
    const ok = await reg({
      redirect_uris: ['https://claude.ai/cb'],
      client_uri: 'https://x.example/',
      logo_uri: 'https://x.example/l.png',
    });
    expect(ok.status).toBe(201);
  });

  it('answers the CORS preflight and sets CORS on responses', async () => {
    const pre = registerOptions();
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect(pre.headers.get('access-control-allow-headers')).toBe('content-type');
    expect(pre.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS');
    const res = await reg({ redirect_uris: ['https://claude.ai/cb'] });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});
