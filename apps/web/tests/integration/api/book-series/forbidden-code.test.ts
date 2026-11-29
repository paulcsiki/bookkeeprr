import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { sessionCookie } from '../../helpers/sessions';
import * as dal from '@/server/db/book-series';
import { POST as postMembers } from '@/app/api/book-series/[id]/members/route';
import { PATCH as patchBookSeries } from '@/app/api/book-series/[id]/route';

describe('collection routes answer a member with code forbidden', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('members POST and collection PATCH carry code forbidden on 403', async () => {
    const bs = await dal.createBookSeries({ name: 'S', contentType: 'ebook', source: 'manual' });
    const member = await sessionCookie('user', 'member');
    const ctx = { params: Promise.resolve({ id: String(bs.id) }) };
    const post = await postMembers(
      new Request(`http://localhost/api/book-series/${bs.id}/members`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: member },
        body: JSON.stringify({ seriesId: 1 }),
      }),
      ctx,
    );
    expect(post.status).toBe(403);
    expect(await post.json()).toMatchObject({ code: 'forbidden' });
    const patch = await patchBookSeries(
      new Request(`http://localhost/api/book-series/${bs.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: member },
        body: JSON.stringify({ name: 'T' }),
      }),
      ctx,
    );
    expect(patch.status).toBe(403);
    expect(await patch.json()).toMatchObject({ code: 'forbidden' });
  });
});
