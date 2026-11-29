import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { requestWith, sessionCookie } from '../helpers/sessions';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse, MessageResponse } from '@/server/openapi/schemas/common';
import { ComicVineSettingsResponse, SettingsOkResponse } from '@/server/openapi/schemas/settings';
import { comicVineApiKeySetting } from '@/server/db/settings/comicvine';
import { GET, PUT } from '@/app/api/settings/comicvine/route';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

describe('GET/PUT /api/settings/comicvine', () => {
  it('GET returns redacted apiKey when set', async () => {
    await comicVineApiKeySetting.set('secretkey');
    const res = await GET(requestWith(await sessionCookie('admin', 'reader-admin')));
    await expectShape(ComicVineSettingsResponse, res, 'GET /api/settings/comicvine');
    const body = await res.json();
    expect(body.apiKey).toBe('****');
  });

  it('GET returns empty string when not set', async () => {
    const res = await GET(requestWith(await sessionCookie('admin', 'reader-admin')));
    const body = await res.json();
    expect(body.apiKey).toBe('');
  });

  it('PUT writes new key', async () => {
    const cookie = await adminCookie();
    const res = await PUT(
      new Request('http://t', {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ apiKey: 'newkey' }),
      }),
    );
    expect(res.status).toBe(200);
    await expectShape(SettingsOkResponse, res, 'PUT /api/settings/comicvine');
    expect(await comicVineApiKeySetting.get()).toBe('newkey');
  });

  it('PUT with empty apiKey retains existing', async () => {
    const cookie = await adminCookie();
    await comicVineApiKeySetting.set('keep-me');
    const res = await PUT(
      new Request('http://t', {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ apiKey: '' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await comicVineApiKeySetting.get()).toBe('keep-me');
  });

  it('PUT 400 on bad shape', async () => {
    const cookie = await adminCookie();
    const res = await PUT(
      new Request('http://t', {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ apiKey: 42 }),
      }),
    );
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'PUT /api/settings/comicvine (400)');
  });
});

describe('GET /api/settings/comicvine is admin-only', () => {
  it('401 without a session', async () => {
    const res = await GET(requestWith(null));
    expect(res.status).toBe(401);
    await expectShape(MessageResponse, res, 'GET /api/settings/comicvine (401)');
  });

  it('403 for a member', async () => {
    const res = await GET(requestWith(await sessionCookie('user', 'reader-member')));
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/settings/comicvine (403)');
  });
});
