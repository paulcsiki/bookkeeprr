/**
 * PATCH and DELETE /api/series/{id} are admin-only, like pause/resume and
 * rename: deleting with deleteFiles removes files from disk. Members get 403
 * (never 401, so the mobile app does not sign them out).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { issueMobileToken } from '@/server/mobile/tokens';
import { getSeries } from '@/server/db/series';
import { DELETE, PATCH } from '@/app/api/series/[id]/route';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { SeriesRowWithGroupPath } from '@/server/openapi/schemas/series';

let h: SeedHandle;
let adminCookie: string;
let memberCookie: string;
let memberBearer: string;

beforeEach(async () => {
  h = await seedDb();
  const admin = await insertUser({
    username: 'admin',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
  const member = await insertUser({
    username: 'member',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  adminCookie = `bookkeeprr_session=${(await createSession({ userId: admin.id, userAgent: null, ipAddress: null })).token}`;
  memberCookie = `bookkeeprr_session=${(await createSession({ userId: member.id, userAgent: null, ipAddress: null })).token}`;
  memberBearer = (await issueMobileToken(member.id)).token;
});
afterEach(() => h.cleanup());

const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

function req(
  method: 'PATCH' | 'DELETE',
  auth: { cookie?: string; bearer?: string },
  body?: unknown,
): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (auth.cookie) headers.cookie = auth.cookie;
  if (auth.bearer) headers.authorization = `Bearer ${auth.bearer}`;
  return new NextRequest(`http://localhost/api/series/${h.seriesId}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('PATCH /api/series/{id} is admin-only', () => {
  it('403 for a member (cookie or Bearer), nothing changes', async () => {
    for (const auth of [{ cookie: memberCookie }, { bearer: memberBearer }]) {
      const res = await PATCH(req('PATCH', auth, { monitoring: 'none' }), ctx(h.seriesId));
      expect(res.status).toBe(403);
      await expectShape(MessageResponse, res, 'PATCH /api/series/{id}');
    }
    expect((await getSeries(h.seriesId))?.monitoring).not.toBe('none');
  });

  it('401 without credentials', async () => {
    const res = await PATCH(req('PATCH', {}, { monitoring: 'none' }), ctx(h.seriesId));
    expect(res.status).toBe(401);
    await expectShape(MessageResponse, res, 'PATCH /api/series/{id}');
  });

  it('200 for an admin', async () => {
    const res = await PATCH(
      req('PATCH', { cookie: adminCookie }, { monitoring: 'none' }),
      ctx(h.seriesId),
    );
    expect(res.status).toBe(200);
    await expectShape(SeriesRowWithGroupPath, res, 'PATCH /api/series/{id}');
    expect((await getSeries(h.seriesId))?.monitoring).toBe('none');
  });
});

describe('DELETE /api/series/{id} is admin-only', () => {
  it('403 for a member (cookie or Bearer), the series stays', async () => {
    for (const auth of [{ cookie: memberCookie }, { bearer: memberBearer }]) {
      const res = await DELETE(req('DELETE', auth), ctx(h.seriesId));
      expect(res.status).toBe(403);
      await expectShape(MessageResponse, res, 'DELETE /api/series/{id}');
    }
    expect(await getSeries(h.seriesId)).not.toBeNull();
  });

  it('401 without credentials', async () => {
    expect((await DELETE(req('DELETE', {}), ctx(h.seriesId))).status).toBe(401);
  });

  it('204 for an admin', async () => {
    const res = await DELETE(req('DELETE', { cookie: adminCookie }), ctx(h.seriesId));
    expect(res.status).toBe(204);
    expect(await getSeries(h.seriesId)).toBeNull();
  });
});
