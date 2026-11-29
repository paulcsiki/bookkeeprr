import { installFetchMock } from '@/lib/e2e-fetch-mock';
import { rowFailure, sourceRows } from '@/features/discover/model';

const originalFetch = globalThis.fetch;

beforeAll(() => {
  installFetchMock();
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

async function get(path: string) {
  const res = await fetch(`https://srv${path}`);
  expect(res.status).toBe(200);
  return res.json();
}

describe('e2e-fetch-mock discover', () => {
  it('manga shelves: a healthy row, a failed row, an in-library title', async () => {
    const body = await get('/api/discover/browse?contentType=manga');
    expect(body.rows.map((r: { id: string }) => r.id)).toEqual(['trending', 'popular', 'fresh']);
    const popular = body.rows[1];
    expect(rowFailure(popular, body.providerErrors)?.provider).toBe('anilist');
    expect(body.rows[0].items[0]).toMatchObject({ sourceId: '105778', inLib: true });
  });

  it('a provider filter returns one healthy row and no errors', async () => {
    const body = await get('/api/discover/browse?contentType=manga&provider=anilist');
    expect(body.rows).toHaveLength(1);
    expect(body.providerErrors).toEqual([]);
  });

  it('sources cover every source state', async () => {
    const body = await get('/api/discover/sources');
    const states = Object.fromEntries(sourceRows(body.sources, []).map((r) => [r.id, r.state]));
    expect(states).toMatchObject({
      anilist: 'ready',
      mal: 'no-key',
      mangadex: 'disabled',
      comicvine: 'no-key',
    });
  });

  it('serves See all and detail', async () => {
    const cat = await get('/api/discover/category?contentType=manga&row=trending&page=1');
    expect(cat.items.length).toBe(10);
    const detail = await get('/api/discover/detail?contentType=manga&source=anilist&id=1');
    expect(detail.genres).toContain('Action');
  });
});
