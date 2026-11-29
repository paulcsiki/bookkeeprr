import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getSeries, updateSeries, updateSeriesMetadata } from '@/server/db/series';
import { POST } from '@/app/api/series/route';
import { PATCH } from '@/app/api/series/[id]/route';
import { reconcileFutureMonitoring } from '@/server/db/series';
import { NextRequest } from 'next/server';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

function post(body: object): Promise<Response> {
  return POST(
    new Request('http://t/api/series', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

async function addManga(over: object): Promise<number> {
  const res = await post({
    anilistId: 900 + Math.floor(Math.random() * 100000),
    status: 'releasing',
    rootPath: '/x',
    qualityProfileId: h.qpId,
    monitoring: 'auto',
    ...over,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

describe('POST /api/series monitoring auto', () => {
  it('resolves to all for a finished or cancelled series, unmarked', async () => {
    for (const status of ['finished', 'cancelled']) {
      const row = await getSeries(await addManga({ status }));
      expect(row?.monitoring).toBe('all');
      expect(row?.monitoringAuto).toBe(false);
    }
  });

  it('resolves to all for a known single volume that is not a releasing serial', async () => {
    const row = await getSeries(await addManga({ totalVolumes: 1, status: 'hiatus' }));
    expect(row?.monitoring).toBe('all');
  });

  it('resolves to future for a releasing series and marks it', async () => {
    const res = await post({
      anilistId: 31337,
      status: 'releasing',
      rootPath: '/x',
      qualityProfileId: h.qpId,
      monitoring: 'auto',
    });
    const body = (await res.json()) as { id: number; monitoring: string };
    expect(body.monitoring).toBe('future');
    expect((await getSeries(body.id))?.monitoringAuto).toBe(true);
  });

  it('explicit modes are never marked', async () => {
    const row = await getSeries(await addManga({ monitoring: 'future' }));
    expect(row?.monitoring).toBe('future');
    expect(row?.monitoringAuto).toBe(false);
  });

  it('a comic add resolves auto to future and an ebook to all', async () => {
    const comic = await post({
      contentType: 'comic',
      comicvineId: 4242,
      titleEnglish: 'Auto Comic',
      qualityProfileId: h.qpId,
      monitoring: 'auto',
    });
    expect(comic.status).toBe(201);
    expect(((await comic.json()) as { monitoring: string }).monitoring).toBe('future');
    const ebook = await post({
      contentType: 'ebook',
      flow: 'single',
      olid: 'OL1W',
      title: 'Auto Book',
      qualityProfileId: h.qpId,
      monitoring: 'auto',
    });
    expect(ebook.status).toBe(201);
    expect(((await ebook.json()) as { monitoring: string }).monitoring).toBe('all');
  });
});

describe('auto monitoring re-resolves when metadata arrives', () => {
  async function addReleasing(): Promise<number> {
    return addManga({ anilistId: 555 + Math.floor(Math.random() * 1e6) });
  }

  it('a hydrate that shows the series finished settles it on all instead of disabling', async () => {
    const id = await addReleasing();
    await updateSeriesMetadata(id, { status: 'finished', totalVolumes: 10 });
    const row = await getSeries(id);
    expect(row?.monitoring).toBe('all');
    expect(row?.monitoringAuto).toBe(false);
  });

  it('a hydrate that shows one volume on a hiatus series settles it on all', async () => {
    const id = await addReleasing();
    await updateSeriesMetadata(id, { status: 'hiatus', totalVolumes: 1 });
    expect((await getSeries(id))?.monitoring).toBe('all');
  });

  it('a releasing manga with one volume so far keeps future and the marker', async () => {
    const id = await addReleasing();
    await updateSeriesMetadata(id, { status: 'releasing', totalVolumes: 1 });
    const row = await getSeries(id);
    expect(row?.monitoring).toBe('future');
    expect(row?.monitoringAuto).toBe(true);
    const added = await getSeries(await addManga({ totalVolumes: 1 }));
    expect(added?.monitoring).toBe('future');
  });

  it('a future to all flip stamps the notice and records an audit event', async () => {
    const id = await addReleasing();
    await updateSeriesMetadata(id, { status: 'finished', totalVolumes: 10 });
    const row = await getSeries(id);
    expect(row?.monitoring).toBe('all');
    expect(row?.monitoringAutoDisabledAt).not.toBeNull();
    const { queryAuditEvents } = await import('@/server/db/audit');
    const { rows } = await queryAuditEvents({}, { limit: 20, offset: 0 });
    expect(rows.filter((r) => r.action === 'series.monitoring_auto_resolved')).toHaveLength(1);
  });

  it('re-resolution never overwrites a monitoring choice made after a stale snapshot', async () => {
    const id = await addReleasing();
    const stale = (await getSeries(id))!;
    await updateSeries(id, { monitoring: 'none' });
    const { getDb } = await import('@/server/db/client');
    getDb().$client.prepare("UPDATE series SET status = 'finished' WHERE id = ?").run(id);
    const { reResolveAutoMonitoring } = await import('@/server/db/series');
    expect(await reResolveAutoMonitoring({ ...stale, status: 'finished' })).toBe(false);
    expect((await getSeries(id))?.monitoring).toBe('none');
  });

  it('a hydrate that keeps it releasing leaves future and the marker', async () => {
    const id = await addReleasing();
    await updateSeriesMetadata(id, { status: 'releasing', totalVolumes: 12 });
    const row = await getSeries(id);
    expect(row?.monitoring).toBe('future');
    expect(row?.monitoringAuto).toBe(true);
  });

  it('does not touch a series whose monitoring was changed by hand', async () => {
    const id = await addReleasing();
    const admin = await insertUser({
      username: 'admin',
      passwordHash: 'x',
      role: 'admin',
      mustChangePassword: false,
    });
    const session = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
    const res = await PATCH(
      new NextRequest(`http://t/api/series/${id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `bookkeeprr_session=${session.token}`,
        },
        body: JSON.stringify({ monitoring: 'future' }),
      }),
      { params: Promise.resolve({ id: String(id) }) },
    );
    expect(res.status).toBe(200);
    expect((await getSeries(id))?.monitoringAuto).toBe(false);
    await updateSeriesMetadata(id, { status: 'finished' });
    // Not auto-marked any more: the ordinary rule drops a finished series' future to none.
    expect((await getSeries(id))?.monitoring).toBe('none');
  });

  it('housekeeping resolves a marked series to all instead of disabling it', async () => {
    const id = await addReleasing();
    await updateSeries(id, { status: 'finished' });
    expect((await getSeries(id))?.monitoring).toBe('all');
    // A marked row whose facts changed without the hook (older write): sweep settles it.
    const id2 = await addReleasing();
    const { getDb } = await import('@/server/db/client');
    getDb().$client.prepare("UPDATE series SET status = 'finished' WHERE id = ?").run(id2);
    await reconcileFutureMonitoring();
    expect((await getSeries(id2))?.monitoring).toBe('all');
  });
});
