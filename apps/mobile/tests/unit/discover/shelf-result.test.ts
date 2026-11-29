/**
 * MD2-3: opening a Discover shelf or See all result keeps the ids and status
 * the server sent, so the detail sheet shows the MyAnimeList link and quick
 * add picks the right monitoring.
 */
import { toResult } from '@/screens/discover/DiscoverHome';
import { toCategoryItem } from '@/api/hooks/useDiscoverCategory';

const base = {
  contentType: 'manga' as const,
  sourceId: '30013',
  title: 'One Punch-Man',
  year: 2012,
  author: 'ONE',
  isbn: null,
  coverUrl: null,
  source: 'anilist',
  detail: null,
  inLib: false,
};

it('toResult keeps sources, malId and status', () => {
  const r = toResult({
    ...base,
    sources: { anilist: 30013, mal: 44347 },
    malId: 44347,
    status: 'finished',
  });
  expect(r.sources).toEqual({ anilist: 30013, mal: 44347 });
  expect(r.malId).toBe(44347);
  expect(r.status).toBe('finished');
});

it('toResult defaults missing ids to null', () => {
  const r = toResult(base);
  expect(r.sources).toBeNull();
  expect(r.malId).toBeNull();
});

it('See all items carry sources, malId and status', () => {
  const item = toCategoryItem({
    contentType: 'light_novel',
    sourceId: 'nu:overlord',
    title: 'Overlord',
    source: 'novelupdates',
    sources: { novelupdates: 'overlord', mal: 12 },
    malId: 12,
    status: 'releasing',
  });
  expect(item.contentType).toBe('novel');
  expect(item.sources).toEqual({ novelupdates: 'overlord', mal: 12 });
  expect(item.malId).toBe(12);
  expect(item.status).toBe('releasing');
});
