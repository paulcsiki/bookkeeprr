import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { GET, POST } from '@/app/api/quality-profiles/route';
import { PATCH, DELETE } from '@/app/api/quality-profiles/[id]/route';
import { getQualityProfile, insertQualityProfile } from '@/server/db/quality-profiles';
import { hasPendingJobForSeries } from '@/server/db/jobs';
import { insertSeries } from '@/server/db/series';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { queryAuditEvents } from '@/server/db/audit';
import { expectShape } from '../../helpers/assert-spec';
import {
  MessageResponse,
  QualityProfileDeleteConflict,
  QualityProfileRow,
  QualityProfilesListResponse,
} from '@/server/openapi/schemas/quality-profiles';

let h: SeedHandle;
let n = 0;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function cookie(role: 'admin' | 'user'): Promise<string> {
  const u = await insertUser({
    username: `${role}-${++n}`,
    passwordHash: await hashPassword('hunter22'),
    role,
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

function req(method: string, c: string | null, body?: unknown): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (c !== null) headers.cookie = c;
  return new Request('http://localhost/api/quality-profiles', {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe('quality profile CRUD', () => {
  it('a size or language change queues a release search for the series on it', async () => {
    const id = await insertQualityProfile({ name: 'Sized' });
    const sid = await insertSeries({
      contentType: 'manga',
      anilistId: 77,
      status: 'releasing',
      rootPath: '/media/x',
      qualityProfileId: id,
      titleEnglish: 'X',
    });
    const admin = await cookie('admin');
    await PATCH(req('PATCH', admin, { name: 'Renamed' }), params(id));
    expect(await hasPendingJobForSeries('series_release_search', sid)).toBe(false);
    await PATCH(req('PATCH', admin, { maxSizeMb: 500 }), params(id));
    expect(await hasPendingJobForSeries('series_release_search', sid)).toBe(true);
  });

  it('re-sending unchanged size and language values queues nothing; unmonitored series are skipped', async () => {
    const id = await insertQualityProfile({ name: 'Same' });
    const mk = (anilistId: number, monitoring?: 'none') =>
      insertSeries({
        contentType: 'manga',
        anilistId,
        status: 'releasing',
        rootPath: `/media/${anilistId}`,
        qualityProfileId: id,
        titleEnglish: `S${anilistId}`,
        ...(monitoring ? { monitoring } : {}),
      });
    const watched = await mk(81);
    const muted = await mk(82, 'none');
    const admin = await cookie('admin');
    const row = (await getQualityProfile(id))!;
    await PATCH(
      req('PATCH', admin, {
        name: 'Same 2',
        minSizeMb: row.minSizeMb,
        maxSizeMb: row.maxSizeMb,
        preferredLanguages: JSON.parse(row.preferredLanguagesJson),
      }),
      params(id),
    );
    expect(await hasPendingJobForSeries('series_release_search', watched)).toBe(false);
    await PATCH(req('PATCH', admin, { minSizeMb: 5 }), params(id));
    expect(await hasPendingJobForSeries('series_release_search', watched)).toBe(true);
    expect(await hasPendingJobForSeries('series_release_search', muted)).toBe(false);
  });

  it('the list no longer exposes preferOriginals', async () => {
    const res = await GET();
    const rows = await expectShape(QualityProfilesListResponse, res, 'GET /api/quality-profiles');
    expect(rows[0]).not.toHaveProperty('preferOriginals');
  });

  it('creates a profile (admin only)', async () => {
    const body = {
      name: 'Digital only',
      preferredGroups: ['1r0n', 'LuCaZ'],
      preferredLanguages: ['en'],
      minSizeMb: 10,
      maxSizeMb: 900,
      preferCompleteBatches: true,
    };
    expect((await POST(req('POST', null, body))).status).toBe(401);
    expect((await POST(req('POST', await cookie('user'), body))).status).toBe(403);
    const res = await POST(req('POST', await cookie('admin'), body));
    expect(res.status).toBe(201);
    const row = await expectShape(QualityProfileRow, res, 'POST /api/quality-profiles');
    expect(row).toMatchObject({
      name: 'Digital only',
      preferredGroupsJson: '["1r0n","LuCaZ"]',
      minSizeMb: 10,
      maxSizeMb: 900,
      preferCompleteBatches: true,
      isDefault: false,
    });
    const { rows } = await queryAuditEvents(
      { action: 'quality_profile.create' },
      { limit: 5, offset: 0 },
    );
    expect(rows).toHaveLength(1);
  });

  it('rejects a min size above the max size and an empty name', async () => {
    const c = await cookie('admin');
    expect((await POST(req('POST', c, { name: 'x', minSizeMb: 10, maxSizeMb: 5 }))).status).toBe(
      400,
    );
    expect((await POST(req('POST', c, { name: '' }))).status).toBe(400);
  });

  it('patches a profile', async () => {
    const id = await insertQualityProfile({ name: 'Old' });
    const res = await PATCH(
      req('PATCH', await cookie('admin'), { name: 'New', preferredGroups: ['G'] }),
      params(id),
    );
    expect(res.status).toBe(200);
    await expectShape(QualityProfileRow, res, 'PATCH /api/quality-profiles/{id}');
    const row = await getQualityProfile(id);
    expect(row?.name).toBe('New');
    expect(row?.preferredGroupsJson).toBe('["G"]');
    expect(
      (await PATCH(req('PATCH', await cookie('admin'), { name: 'x' }), params(999))).status,
    ).toBe(404);
  });

  it('deletes an unused profile; refuses the default and one in use', async () => {
    const c = await cookie('admin');
    const spare = await insertQualityProfile({ name: 'Spare' });
    const used = await insertQualityProfile({ name: 'Used' });
    await insertSeries({
      anilistId: 77,
      status: 'releasing',
      rootPath: '/media/manga/A',
      qualityProfileId: used,
      titleEnglish: 'A',
    });

    const def = await DELETE(req('DELETE', c), params(h.qpId));
    expect(def.status).toBe(409);
    await expectShape(QualityProfileDeleteConflict, def, 'DELETE /api/quality-profiles/{id}');

    const inUse = await DELETE(req('DELETE', c), params(used));
    expect(inUse.status).toBe(409);
    const body = await expectShape(
      QualityProfileDeleteConflict,
      inUse,
      'DELETE /api/quality-profiles/{id}',
    );
    expect(body.seriesCount).toBe(1);
    expect(body.message).toContain('1 series');

    const ok = await DELETE(req('DELETE', c), params(spare));
    expect(ok.status).toBe(200);
    expect(await getQualityProfile(spare)).toBeNull();

    const nf = await DELETE(req('DELETE', c), params(spare));
    expect(nf.status).toBe(404);
    await expectShape(MessageResponse, nf, 'DELETE /api/quality-profiles/{id}');
  });
});
