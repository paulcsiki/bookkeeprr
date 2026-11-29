import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { adminCookie } from '../../helpers/auth';
import { sessionCookie } from '../helpers/sessions';
import { POST } from '@/app/api/series/route';
import { getSeries } from '@/server/db/series';
import * as dal from '@/server/db/book-series';
import { listAllMemberships } from '@/server/db/book-series';

let h: SeedHandle;
let admin: string;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  admin = await adminCookie();
});
afterEach(() => h.cleanup());

function req(body: unknown, cookie?: string): Request {
  return new Request('http://localhost/api/series', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

const ebook = (over: Record<string, unknown> = {}) => ({
  contentType: 'ebook',
  flow: 'single',
  olid: 'OL1W',
  title: 'Book One',
  qualityProfileId: 1,
  ...over,
});

describe('POST /api/series with bookSeriesId', () => {
  it('joins the new ebook to the collection as a manual member', async () => {
    const bs = await dal.createBookSeries({ name: 'Saga', contentType: 'ebook', source: 'manual' });
    const res = await POST(req(ebook({ qualityProfileId: h.qpId, bookSeriesId: bs.id }), admin));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: number; bookSeries: { id: number; moved: unknown[] } };
    expect(body.bookSeries).toMatchObject({ id: bs.id, name: 'Saga', linkSource: 'manual' });
    expect(body.bookSeries.moved).toEqual([]);
    const members = await listAllMemberships();
    expect(members.some((m) => m.seriesId === body.id && m.bookSeriesId === bs.id)).toBe(true);
  });

  it('joins a new audiobook too', async () => {
    const bs = await dal.createBookSeries({
      name: 'Listen',
      contentType: 'audiobook',
      source: 'manual',
    });
    const res = await POST(
      req(
        {
          contentType: 'audiobook',
          title: 'Part One',
          qualityProfileId: h.qpId,
          bookSeriesId: bs.id,
        },
        admin,
      ),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: number };
    expect((await getSeries(body.id))?.contentType).toBe('audiobook');
    expect((await listAllMemberships()).some((m) => m.seriesId === body.id)).toBe(true);
  });

  it('404 book-series-not-found creates nothing', async () => {
    const res = await POST(req(ebook({ qualityProfileId: h.qpId, bookSeriesId: 9999 }), admin));
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'book-series-not-found' });
    expect((await listAllMemberships()).length).toBe(0);
    const again = await POST(req(ebook({ qualityProfileId: h.qpId }), admin));
    expect(again.status).toBe(201);
  });

  it.each([
    [
      'manga',
      { contentType: 'manga', titleEnglish: 'M', status: 'releasing', granularity: 'volume' },
    ],
    ['comic', { contentType: 'comic', comicvineId: 1, titleEnglish: 'C', status: 'releasing' }],
  ])('400 for %s', async (_n, body) => {
    const bs = await dal.createBookSeries({ name: 'S', contentType: 'ebook', source: 'manual' });
    const res = await POST(req({ ...body, qualityProfileId: h.qpId, bookSeriesId: bs.id }, admin));
    expect(res.status).toBe(400);
  });

  it('422 when the collection is of another content type, nothing created', async () => {
    const bs = await dal.createBookSeries({
      name: 'Audio',
      contentType: 'audiobook',
      source: 'manual',
    });
    const res = await POST(req(ebook({ qualityProfileId: h.qpId, bookSeriesId: bs.id }), admin));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'book-series-content-type-mismatch' });
  });

  it('403 for a member (joining a collection is admin only)', async () => {
    const bs = await dal.createBookSeries({ name: 'S', contentType: 'ebook', source: 'manual' });
    const member = await sessionCookie('user', 'member');
    const res = await POST(req(ebook({ qualityProfileId: h.qpId, bookSeriesId: bs.id }), member));
    expect(res.status).toBe(403);
  });
});
