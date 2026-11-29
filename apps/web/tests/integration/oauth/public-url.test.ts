import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { publicUrlSetting } from '@/server/db/settings/public-url';
import { mcpResourceUrl, resolvePublicOrigin } from '@/server/oauth/public-url';
import { GET, PUT } from '@/app/api/settings/public-url/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function cookieFor(role: 'admin' | 'user'): Promise<string> {
  const user = await insertUser({
    username: role,
    passwordHash: await hashPassword('hunter22'),
    role,
    mustChangePassword: false,
  });
  const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

function put(cookie: string, body: unknown): Promise<Response> {
  return PUT(
    new Request('http://test/api/settings/public-url', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    }),
  );
}

describe('resolvePublicOrigin', () => {
  it('prefers the configured url (origin only) over headers', async () => {
    await publicUrlSetting.set({ url: 'https://books.example.com/' });
    const req = new Request('http://test/x', {
      headers: { 'x-forwarded-proto': 'http', 'x-forwarded-host': 'other', host: 'h' },
    });
    expect(await resolvePublicOrigin(req)).toBe('https://books.example.com');
  });

  it('uses the first forwarded proto/host values', async () => {
    const req = new Request('http://test/x', {
      headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'a.example, b.example' },
    });
    expect(await resolvePublicOrigin(req)).toBe('https://a.example');
  });

  it('combines X-Forwarded-Proto with the Host header when X-Forwarded-Host is absent', async () => {
    const req = new Request('http://test/x', {
      headers: { 'x-forwarded-proto': 'https, http', host: 'books.example' },
    });
    expect(await resolvePublicOrigin(req)).toBe('https://books.example');
  });

  it('falls back to the Host header with http', async () => {
    const req = new Request('http://test/x', { headers: { host: 'h:8080' } });
    expect(await resolvePublicOrigin(req)).toBe('http://h:8080');
  });

  it('builds the MCP resource url', () => {
    expect(mcpResourceUrl('https://a.example')).toBe('https://a.example/api/mcp');
  });
});

describe('/api/settings/public-url', () => {
  it('rejects non-admin PUT with 403', async () => {
    expect((await put(await cookieFor('user'), { url: 'https://x' })).status).toBe(403);
  });

  it('rejects non-http schemes and paths with 422', async () => {
    const cookie = await cookieFor('admin');
    expect((await put(cookie, { url: 'ftp://x' })).status).toBe(422);
    expect((await put(cookie, { url: 'https://x/sub' })).status).toBe(422);
  });

  it('saves, clears, and GET reports effective', async () => {
    const cookie = await cookieFor('admin');
    expect((await put(cookie, { url: 'https://books.example.com/' })).status).toBe(200);
    let r = await GET(new Request('http://test/api/settings/public-url', { headers: { cookie } }));
    expect(await r.json()).toEqual({
      url: 'https://books.example.com',
      effective: 'https://books.example.com',
    });
    expect((await put(cookie, { url: null })).status).toBe(200);
    r = await GET(
      new Request('http://test/api/settings/public-url', {
        headers: { cookie, host: 'h:8080' },
      }),
    );
    expect(await r.json()).toEqual({ url: null, effective: 'http://h:8080' });
  });
});
