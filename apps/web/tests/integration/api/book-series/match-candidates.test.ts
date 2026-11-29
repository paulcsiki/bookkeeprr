import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { adminCookie } from '../../../helpers/auth';
import { expectShape } from '../../../helpers/assert-spec';
import { insertSeries } from '@/server/db/series';
import * as candidatesMod from '@/server/integrations/book-series/candidates';
import { MatchCandidatesResponse } from '@/server/openapi/schemas/book-series';
import { POST } from '@/app/api/book-series/match-candidates/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  h.cleanup();
  vi.restoreAllMocks();
});

function req(body: unknown, cookie: string): Request {
  return new Request('http://localhost/api/book-series/match-candidates', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

const CANDIDATE = {
  source: 'googlebooks' as const,
  contentType: 'ebook' as const,
  externalId: 'gb-1',
  name: 'Mistborn',
  coverUrl: null,
  description: null,
  totalBooks: 2,
  entries: [],
  matchedSeriesIds: [],
};

describe('POST /api/book-series/match-candidates', () => {
  it('selection mode: loads the rows and returns ranked candidates', async () => {
    const s1 = await insertSeries({
      contentType: 'ebook',
      status: 'finished',
      rootPath: '/t/1',
      qualityProfileId: h.qpId,
      titleEnglish: 'The Final Empire',
    });
    const spy = vi
      .spyOn(candidatesMod, 'candidatesFromSelection')
      .mockResolvedValue([{ ...CANDIDATE, matchedSeriesIds: [s1] }]);

    const res = await POST(req({ contentType: 'ebook', seriesIds: [s1] }, await adminCookie()));

    expect(res.status).toBe(200);
    await expectShape(MatchCandidatesResponse, res, 'POST /api/book-series/match-candidates 200');
    const body = (await res.clone().json()) as { candidates: unknown[] };
    expect(body.candidates).toHaveLength(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('query mode: delegates to candidatesFromQuery', async () => {
    const spy = vi.spyOn(candidatesMod, 'candidatesFromQuery').mockResolvedValue([CANDIDATE]);
    const res = await POST(req({ contentType: 'ebook', query: 'mistborn' }, await adminCookie()));
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('ebook', 'mistborn');
  });

  it('query mode: 422 providers-unavailable when every provider failed', async () => {
    vi.spyOn(candidatesMod, 'candidatesFromQuery').mockRejectedValue(
      new candidatesMod.ProvidersUnavailableError(),
    );
    const res = await POST(req({ contentType: 'ebook', query: 'mistborn' }, await adminCookie()));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'providers-unavailable' });
  });

  it('422 on unknown seriesIds and on content-type mismatch', async () => {
    const res = await POST(req({ contentType: 'ebook', seriesIds: [999999] }, await adminCookie()));
    expect(res.status).toBe(422);

    const manga = await insertSeries({
      contentType: 'manga',
      status: 'finished',
      rootPath: '/t/m',
      qualityProfileId: h.qpId,
      titleEnglish: 'Some Manga',
    });
    const res2 = await POST(req({ contentType: 'ebook', seriesIds: [manga] }, await adminCookie()));
    expect(res2.status).toBe(422);
  });

  it('400 when neither seriesIds nor query is given; 401 without auth', async () => {
    const res = await POST(req({ contentType: 'ebook' }, await adminCookie()));
    expect(res.status).toBe(400);
    const res2 = await POST(req({ contentType: 'ebook', query: 'x' }, ''));
    expect(res2.status).toBe(401);
  });

  it('400 when both seriesIds and query are given', async () => {
    const res = await POST(
      req({ contentType: 'ebook', seriesIds: [1], query: 'x' }, await adminCookie()),
    );
    expect(res.status).toBe(400);
  });
});
