import { useLibraryFilter } from '@/state/libraryFilterStore';

beforeEach(() => useLibraryFilter.getState().reset());

it('starts with sane defaults', () => {
  const s = useLibraryFilter.getState();
  expect(s.contentTypes).toEqual([]);
  expect(s.read).toBe('all');
  expect(s.mon).toBe('all');
  expect(s.health).toBe('all');
  expect(s.sort).toBe('added_at:desc');
});

it('toggleContentType adds and removes a type', () => {
  useLibraryFilter.getState().toggleContentType('manga');
  expect(useLibraryFilter.getState().contentTypes).toEqual(['manga']);
  useLibraryFilter.getState().toggleContentType('manga');
  expect(useLibraryFilter.getState().contentTypes).toEqual([]);
});

it('setRead / setMon / setHealth / setSort update values', () => {
  useLibraryFilter.getState().setRead('finished');
  expect(useLibraryFilter.getState().read).toBe('finished');
  useLibraryFilter.getState().setMon('unmonitored');
  expect(useLibraryFilter.getState().mon).toBe('unmonitored');
  useLibraryFilter.getState().setHealth('missing');
  expect(useLibraryFilter.getState().health).toBe('missing');
  useLibraryFilter.getState().setSort('title:asc');
  expect(useLibraryFilter.getState().sort).toBe('title:asc');
});

it('reset returns to defaults', () => {
  const s = useLibraryFilter.getState();
  s.toggleContentType('manga');
  s.setRead('reading');
  s.setMon('monitored');
  s.setHealth('complete');
  s.setSort('title:asc');
  s.reset();
  const after = useLibraryFilter.getState();
  expect(after.contentTypes).toEqual([]);
  expect(after.read).toBe('all');
  expect(after.mon).toBe('all');
  expect(after.health).toBe('all');
  expect(after.sort).toBe('added_at:desc');
});

it('isFiltered reflects non-default state', () => {
  expect(useLibraryFilter.getState().isFiltered()).toBe(false);
  useLibraryFilter.getState().setRead('finished');
  expect(useLibraryFilter.getState().isFiltered()).toBe(true);
  useLibraryFilter.getState().reset();
  useLibraryFilter.getState().setHealth('missing');
  expect(useLibraryFilter.getState().isFiltered()).toBe(true);
});

it('facetCount counts reading, monitoring and on-disk facets only', () => {
  const s = useLibraryFilter.getState();
  expect(s.facetCount()).toBe(0);
  s.setSort('title:desc');
  s.toggleContentType('manga');
  expect(useLibraryFilter.getState().facetCount()).toBe(0);
  s.setRead('reading');
  s.setHealth('error');
  expect(useLibraryFilter.getState().facetCount()).toBe(2);
});

it('isNarrowed ignores sort but counts type chips and facets', () => {
  useLibraryFilter.getState().setSort('type');
  expect(useLibraryFilter.getState().isNarrowed()).toBe(false);
  useLibraryFilter.getState().setContentTypes(['audio']);
  expect(useLibraryFilter.getState().isNarrowed()).toBe(true);
  useLibraryFilter.getState().clearFilters();
  expect(useLibraryFilter.getState().isNarrowed()).toBe(false);
  expect(useLibraryFilter.getState().sort).toBe('type');
});
