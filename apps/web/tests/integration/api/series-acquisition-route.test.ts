import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { sessionCookie } from '../helpers/sessions';
import { expectShape } from '../../helpers/assert-spec';
import { insertUser } from '@/server/db/users';
import { generateApiKey } from '@/server/db/api-keys';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { SeriesAcquisitionResponse } from '@/server/openapi/schemas/series';
import { ErrorResponse } from '@/server/openapi/schemas/common';
import { GET } from '@/app/api/series/[id]/acquisition/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

const asNext = (cookie: string | null): NextRequest =>
  new NextRequest('http://t', { headers: cookie === null ? {} : { cookie } });

const ctx = (id: string | number): { params: Promise<{ id: string }> } => ({
  params: Promise.resolve({ id: String(id) }),
});

describe('GET /api/series/{id}/acquisition', () => {
  it('returns units for a member session', async () => {
    const cookie = await sessionCookie('user');
    const res = await GET(asNext(cookie), ctx(h.seriesId));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    await expectShape(SeriesAcquisitionResponse, res, 'GET /api/series/{id}/acquisition');
    const body = await res.clone().json();
    expect(body.seriesId).toBe(h.seriesId);
    expect(body.units.length).toBeGreaterThanOrEqual(1);
    expect(body.counts.total).toBe(body.units.length);
  });

  it('returns 401 without auth', async () => {
    const res = await GET(asNext(null), ctx(h.seriesId));
    expect(res.status).toBe(401);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/acquisition 401');
  });

  it('returns 401 for the system X-Api-Key actor', async () => {
    await apiKeySetting.set({ key: 'secret-key', createdAt: '2026-05-24T00:00:00Z' });
    const res = await GET(
      new NextRequest('http://t', { headers: { 'x-api-key': 'secret-key' } }),
      ctx(h.seriesId),
    );
    expect(res.status).toBe(401);
  });

  it('returns 404 for unknown id', async () => {
    const cookie = await sessionCookie('user');
    const res = await GET(asNext(cookie), ctx(99999));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('returns 400 for an invalid id', async () => {
    const cookie = await sessionCookie('user');
    const res = await GET(asNext(cookie), ctx('abc'));
    expect(res.status).toBe(400);
  });

  it('accepts a Bearer personal key', async () => {
    const u = await insertUser({
      username: 'bob',
      passwordHash: 'x',
      role: 'user',
      mustChangePassword: false,
    });
    const key = await generateApiKey(u.id, 'k');
    const res = await GET(
      new NextRequest('http://t', { headers: { authorization: `Bearer ${key.plaintext}` } }),
      ctx(h.seriesId),
    );
    expect(res.status).toBe(200);
  });
});
