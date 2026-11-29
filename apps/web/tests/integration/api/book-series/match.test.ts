import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { adminCookie } from '../../../helpers/auth';
import { expectShape } from '../../../helpers/assert-spec';
import * as dal from '@/server/db/book-series';
import { BookSeriesDetailResponse } from '@/server/openapi/schemas/book-series';
import { POST } from '@/app/api/book-series/[id]/match/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  h.cleanup();
});

const ctx = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });

function req(id: number | string, body: unknown, cookie: string): Request {
  return new Request(`http://localhost/api/book-series/${id}/match`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

const CANDIDATE = {
  source: 'openlibrary' as const,
  contentType: 'ebook' as const,
  externalId: '/series/OL9S',
  name: 'His Dark Materials',
  coverUrl: 'http://c/hdm.jpg',
  description: null,
  totalBooks: 3,
  entries: [
    { position: 1, title: 'Northern Lights', externalRef: '/works/OL1W', coverUrl: null },
    { position: 2, title: 'The Subtle Knife', externalRef: '/works/OL2W', coverUrl: null },
  ],
  matchedSeriesIds: [],
};

describe('POST /api/book-series/{id}/match', () => {
  it('stamps the identity and returns the refreshed detail', async () => {
    const bs = await dal.createBookSeries({
      name: 'Blank',
      contentType: 'ebook',
      source: 'manual',
    });

    const res = await POST(req(bs.id, { candidate: CANDIDATE }, await adminCookie()), ctx(bs.id));

    expect(res.status).toBe(200);
    await expectShape(BookSeriesDetailResponse, res, 'POST /api/book-series/{id}/match 200');
    const body = (await res.clone().json()) as { name: string; source: string; books: unknown[] };
    expect(body.name).toBe('His Dark Materials');
    expect(body.source).toBe('openlibrary');
    expect(body.books).toHaveLength(2);
  });

  it('409 with the other collection id when another collection holds that identity', async () => {
    const other = await dal.createBookSeries({
      name: 'His Dark Materials',
      contentType: 'ebook',
      source: 'openlibrary',
      externalId: CANDIDATE.externalId,
    });
    const bs = await dal.createBookSeries({
      name: 'Wrong',
      contentType: 'ebook',
      source: 'manual',
    });
    const res = await POST(req(bs.id, { candidate: CANDIDATE }, await adminCookie()), ctx(bs.id));
    expect(res.status).toBe(409);
    const body = (await res.json()) as { existingBookSeriesId: number };
    expect(body.existingBookSeriesId).toBe(other.id);
    const after = await dal.getBookSeries(bs.id);
    expect(after?.bookSeries.name).toBe('Wrong');
  });

  it('404 for a missing collection, 422 for content-type mismatch, 400 for a bad id', async () => {
    const missing = await POST(
      req(999999, { candidate: CANDIDATE }, await adminCookie()),
      ctx(999999),
    );
    expect(missing.status).toBe(404);

    const audio = await dal.createBookSeries({
      name: 'A',
      contentType: 'audiobook',
      source: 'manual',
    });
    const mismatch = await POST(
      req(audio.id, { candidate: CANDIDATE }, await adminCookie()),
      ctx(audio.id),
    );
    expect(mismatch.status).toBe(422);

    const bad = await POST(req('abc', { candidate: CANDIDATE }, await adminCookie()), ctx('abc'));
    expect(bad.status).toBe(400);
  });

  it('401 without auth', async () => {
    const res = await POST(req(1, { candidate: CANDIDATE }, ''), ctx(1));
    expect(res.status).toBe(401);
  });
});
