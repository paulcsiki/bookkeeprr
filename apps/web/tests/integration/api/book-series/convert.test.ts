import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { adminCookie } from '../../../helpers/auth';
import { expectShape } from '../../../helpers/assert-spec';
import { insertSeries } from '@/server/db/series';
import * as dal from '@/server/db/book-series';
import { ConvertToBookSeriesResponse } from '@/server/openapi/schemas/book-series';
import { POST } from '@/app/api/book-series/convert/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  h.cleanup();
});

function req(body: unknown, cookie: string): Request {
  return new Request('http://localhost/api/book-series/convert', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

const CANDIDATE = {
  source: 'googlebooks' as const,
  contentType: 'ebook' as const,
  externalId: 'gb-mist',
  name: 'Mistborn',
  coverUrl: 'http://c/s.jpg',
  description: 'An epic.',
  totalBooks: 3,
  entries: [
    { position: 1, title: 'The Final Empire', externalRef: 'gb-1', coverUrl: null },
    { position: 2, title: 'The Well of Ascension', externalRef: 'gb-2', coverUrl: null },
  ],
  matchedSeriesIds: [],
};

async function makeEbook(title: string): Promise<number> {
  return insertSeries({
    contentType: 'ebook',
    status: 'finished',
    rootPath: `/t/${title}`,
    qualityProfileId: h.qpId,
    titleEnglish: title,
  });
}

describe('POST /api/book-series/convert', () => {
  it('converts a selection with a candidate and returns the result shape', async () => {
    const s1 = await makeEbook('The Final Empire');
    const s2 = await makeEbook('The Well of Ascension');

    const res = await POST(req({ seriesIds: [s1, s2], candidate: CANDIDATE }, await adminCookie()));

    expect(res.status).toBe(200);
    await expectShape(ConvertToBookSeriesResponse, res, 'POST /api/book-series/convert 200');
    const body = (await res.clone().json()) as { bookSeriesId: number; merged: boolean };
    expect(body.merged).toBe(false);
    const detail = (await dal.getBookSeries(body.bookSeriesId))!;
    expect(detail.bookSeries.name).toBe('Mistborn');
    expect(detail.members).toHaveLength(2);
  });

  it('manualName path creates a blank manual collection', async () => {
    const s1 = await makeEbook('Lonely');
    const res = await POST(req({ seriesIds: [s1], manualName: 'My Shelf' }, await adminCookie()));
    expect(res.status).toBe(200);
    const body = (await res.clone().json()) as { bookSeriesId: number };
    const detail = (await dal.getBookSeries(body.bookSeriesId))!;
    expect(detail.bookSeries.source).toBe('manual');
  });

  it('400 when both or neither of candidate/manualName are given', async () => {
    const s1 = await makeEbook('A');
    const both = await POST(
      req({ seriesIds: [s1], candidate: CANDIDATE, manualName: 'x' }, await adminCookie()),
    );
    expect(both.status).toBe(400);
    const neither = await POST(req({ seriesIds: [s1] }, await adminCookie()));
    expect(neither.status).toBe(400);
  });

  it('targetBookSeriesId merges the titles into any existing collection', async () => {
    const target = await dal.createBookSeries({
      name: 'Hand Made',
      contentType: 'ebook',
      source: 'manual',
    });
    const other = await dal.createBookSeries({
      name: 'Other',
      contentType: 'ebook',
      source: 'manual',
    });
    const s1 = await makeEbook('A');
    const s2 = await makeEbook('B');
    await dal.assignMemberMoving(other.id, s2, null);
    const cookie = await adminCookie();

    const res = await POST(req({ seriesIds: [s1, s2], targetBookSeriesId: target.id }, cookie));
    expect(res.status).toBe(200);
    await expectShape(ConvertToBookSeriesResponse, res, 'POST /api/book-series/convert 200');
    const body = (await res.clone().json()) as {
      bookSeriesId: number;
      merged: boolean;
      moved: { seriesId: number; fromBookSeriesId: number }[];
    };
    expect(body).toMatchObject({ bookSeriesId: target.id, merged: true });
    expect(body.moved).toEqual([{ seriesId: s2, fromBookSeriesId: other.id }]);
    const detail = (await dal.getBookSeries(target.id))!;
    expect(detail.members.map((m) => m.series.id).sort()).toEqual([s1, s2].sort());
    expect(detail.bookSeries.name).toBe('Hand Made');
    expect(detail.members.every((m) => m.member.linkSource === 'manual')).toBe(true);
  });

  it('targetBookSeriesId: 404 for an unknown collection, 422 for another content type, 400 with a candidate', async () => {
    const cookie = await adminCookie();
    const s1 = await makeEbook('A');
    const missing = await POST(req({ seriesIds: [s1], targetBookSeriesId: 9999 }, cookie));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'book-series-not-found' });
    const audioBs = await dal.createBookSeries({
      name: 'Audio',
      contentType: 'audiobook',
      source: 'manual',
    });
    const mismatch = await POST(req({ seriesIds: [s1], targetBookSeriesId: audioBs.id }, cookie));
    expect(mismatch.status).toBe(422);
    const bs = await dal.createBookSeries({ name: 'B', contentType: 'ebook', source: 'manual' });
    const both = await POST(
      req({ seriesIds: [s1], targetBookSeriesId: bs.id, candidate: CANDIDATE }, cookie),
    );
    expect(both.status).toBe(400);
  });

  it('422 on domain failures (mixed types, unknown ids)', async () => {
    const s1 = await makeEbook('A');
    const audio = await insertSeries({
      contentType: 'audiobook',
      status: 'finished',
      rootPath: '/t/a',
      qualityProfileId: h.qpId,
      titleEnglish: 'B',
    });
    const mixed = await POST(
      req({ seriesIds: [s1, audio], candidate: CANDIDATE }, await adminCookie()),
    );
    expect(mixed.status).toBe(422);
    const unknown = await POST(req({ seriesIds: [999999], manualName: 'x' }, await adminCookie()));
    expect(unknown.status).toBe(422);
  });

  it('401 without auth', async () => {
    const res = await POST(req({ seriesIds: [1], manualName: 'x' }, ''));
    expect(res.status).toBe(401);
  });
});
