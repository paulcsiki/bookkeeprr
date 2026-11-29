import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { GET } from '@/app/api/library/destination/route';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { contentTypePathsSetting } from '@/server/db/settings/library';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse } from '@/server/openapi/schemas/common';
import { LibraryDestinationResponse } from '@/server/openapi/schemas/library';

let h: SeedHandle;
let cookie: string;
let prevRoot: string | undefined;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const user = await insertUser({
    username: 'member',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  cookie = `bookkeeprr_session=${s.token}`;
  prevRoot = process.env.BOOKKEEPRR_MEDIA_ROOT;
  process.env.BOOKKEEPRR_MEDIA_ROOT = '/data';
});
afterEach(() => {
  if (prevRoot === undefined) delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  else process.env.BOOKKEEPRR_MEDIA_ROOT = prevRoot;
  h.cleanup();
});

function req(qs: string, headers: Record<string, string> = { cookie }): NextRequest {
  return new NextRequest(`http://localhost/api/library/destination?${qs}`, { headers });
}

describe('GET /api/library/destination', () => {
  it('returns media root + type folder by default', async () => {
    const res = await GET(req('contentType=comic'));
    expect(res.status).toBe(200);
    const body = await expectShape(LibraryDestinationResponse, res, 'GET /api/library/destination');
    expect(body).toEqual({ contentType: 'comic', dir: '/data/comics' });
  });

  it('honours a per-type library root override', async () => {
    const current = await contentTypePathsSetting.get();
    await contentTypePathsSetting.set({
      ...current,
      audiobook: { ...(current.audiobook ?? {}), libraryRoot: '/mnt/audio' },
    } as typeof current);
    const res = await GET(req('contentType=audiobook'));
    expect(((await res.json()) as { dir: string }).dir).toBe('/mnt/audio');
  });

  it('400s an unknown content type', async () => {
    const res = await GET(req('contentType=novel'));
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'GET /api/library/destination');
  });

  it('401s without credentials', async () => {
    const res = await GET(req('contentType=manga', {}));
    expect(res.status).toBe(401);
  });
});
