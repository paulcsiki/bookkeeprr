import type { SeriesSummary } from '@/api/schemas';
import {
  availabilityText,
  bookStatus,
  coverCluster,
  coverPill,
  freshLabel,
  seriesCardA11yLabel,
  seriesDotState,
} from '@/features/library/cardStatus';

const s = (over: Partial<SeriesSummary> = {}): SeriesSummary => ({
  id: 1,
  title: 'Vinland Saga',
  contentType: 'manga',
  coverUrl: null,
  monitored: true,
  volumes: 27,
  downloaded: 16,
  groupId: null,
  groupPath: '',
  ...over,
});

describe('seriesDotState', () => {
  it('complete / missing (partial or nothing) from the counts', () => {
    expect(seriesDotState(s({ downloaded: 27 }))).toBe('complete');
    expect(seriesDotState(s())).toBe('missing');
    expect(seriesDotState(s({ downloaded: 0 }))).toBe('missing');
  });
  it('uses the known total over the tracked volume count', () => {
    expect(seriesDotState(s({ volumes: 16, totalVolumes: 27 }))).toBe('missing');
  });
  it('server error and downloading health', () => {
    expect(seriesDotState(s({ health: 'error' }))).toBe('error');
    expect(seriesDotState(s({ health: 'downloading' }))).toBe('downloading');
  });
  it('a live download wins', () => {
    expect(seriesDotState(s({ health: 'error' }), 0.3)).toBe('downloading');
    expect(seriesDotState(s({ downloaded: 27 }), 0)).toBe('downloading');
  });
});

describe('availabilityText', () => {
  const short = { short: true };
  const long = { short: false };
  it('complete, and On disk for single-file types', () => {
    expect(availabilityText(s({ downloaded: 27 }), short)).toBe('Complete');
    const book = s({ contentType: 'ebook', volumes: 1, downloaded: 1 });
    expect(availabilityText(book, short)).toBe('On disk');
    expect(availabilityText({ ...book, contentType: 'audio' }, long)).toBe('On disk');
  });
  it('partial: short percentage vs full missing count', () => {
    expect(availabilityText(s(), short)).toBe('59% on disk');
    expect(availabilityText(s(), long)).toBe('11 missing · 59%');
  });
  it('nothing on disk', () => {
    expect(availabilityText(s({ downloaded: 0 }), short)).toBe('Not on disk');
    expect(availabilityText(s({ downloaded: 0 }), long)).toBe('Not on disk');
  });
  it('downloading, with and without live progress', () => {
    expect(availabilityText(s(), { short: true, liveProgress: 0.64 })).toBe('Grabbing 64%');
    expect(availabilityText(s(), { short: false, liveProgress: 0.64 })).toBe('Downloading · 64%');
    expect(availabilityText(s({ health: 'downloading' }), short)).toBe('Grabbing');
    expect(availabilityText(s({ health: 'downloading' }), long)).toBe('Downloading');
  });
  it('error', () => {
    expect(availabilityText(s({ health: 'error' }), short)).toBe('Grab failed');
    expect(availabilityText(s({ health: 'error' }), long)).toBe('Grab failed');
  });
});

describe('bookStatus (derived from members)', () => {
  const m = (id: number, over: Partial<SeriesSummary> = {}) =>
    s({ id, contentType: 'ebook', volumes: 1, downloaded: 1, ...over });
  it('complete when every book is a member on disk', () => {
    const st = bookStatus({ totalBooks: 2, memberCount: 2 }, [m(1), m(2)]);
    expect(st).toMatchObject({ state: 'complete', short: 'Complete', long: 'Complete' });
  });
  it('missing when the known total has unowned books', () => {
    const st = bookStatus({ totalBooks: 5, memberCount: 2 }, [m(1), m(2)]);
    expect(st).toMatchObject({
      state: 'missing',
      owned: 2,
      total: 5,
      short: '40% on disk',
      long: '3 missing · 40%',
    });
  });
  it('missing when a member has nothing on disk', () => {
    expect(
      bookStatus({ totalBooks: null, memberCount: 2 }, [m(1), m(2, { downloaded: 0 })]).state,
    ).toBe('missing');
  });
  it('error beats downloading beats missing', () => {
    const members = [
      m(1, { health: 'error' }),
      m(2, { health: 'downloading' }),
      m(3, { downloaded: 0 }),
    ];
    expect(bookStatus({ totalBooks: 3, memberCount: 3 }, members).state).toBe('error');
    expect(bookStatus({ totalBooks: 3, memberCount: 3 }, members.slice(1)).state).toBe(
      'downloading',
    );
  });
  it('a live member download makes the stack downloading', () => {
    const st = bookStatus({ totalBooks: 2, memberCount: 2 }, [m(1), m(2)], new Map([[2, 0.5]]));
    expect(st.state).toBe('downloading');
    expect(st.short).toBe('Grabbing');
  });
});

describe('new this week', () => {
  const fresh = { newestReleaseAt: '2026-11-21T10:00:00Z', newestLabel: 'Vol 14' };
  it('freshLabel', () => {
    expect(freshLabel(s())).toBeNull();
    expect(freshLabel(s(fresh))).toBe('Vol 14');
    expect(freshLabel(s({ newestReleaseAt: fresh.newestReleaseAt, newestLabel: null }))).toBe('');
  });
  it('monitored + new: chip and ring', () => {
    expect(coverCluster(s(fresh), true)).toEqual({ eye: false, newChip: true, ring: true });
  });
  it('unmonitored + new on a narrow grid: ring only, no chip', () => {
    expect(coverCluster(s({ ...fresh, monitored: false }), true)).toEqual({
      eye: true,
      newChip: false,
      ring: true,
    });
  });
  it('unmonitored + new on a wide grid keeps the chip', () => {
    expect(coverCluster(s({ ...fresh, monitored: false }), false).newChip).toBe(true);
  });
  it('nothing new: no chip, no ring', () => {
    expect(coverCluster(s({ monitored: false }), true)).toEqual({
      eye: true,
      newChip: false,
      ring: false,
    });
  });
});

describe('coverPill', () => {
  it('only while downloading or on error', () => {
    expect(coverPill(s())).toBeNull();
    expect(coverPill(s({ downloaded: 0 }))).toBeNull();
    expect(coverPill(s({ downloaded: 27 }))).toBeNull();
    expect(coverPill(s(), 0.64)).toEqual({ tone: 'info', label: '64%', downloading: true });
    expect(coverPill(s({ health: 'downloading' }))?.label).toBe('Downloading');
    expect(coverPill(s({ health: 'error' }))).toEqual({
      tone: 'err',
      label: 'Error',
      downloading: false,
    });
  });
});

describe('seriesCardA11yLabel', () => {
  it('carries the full availability wording, new and not monitored', () => {
    expect(seriesCardA11yLabel(s())).toBe('Vinland Saga, Manga, 11 missing · 59%');
    expect(seriesCardA11yLabel(s(), 0.64)).toBe('Vinland Saga, Manga, Downloading · 64%');
    expect(
      seriesCardA11yLabel(
        s({ monitored: false, newestReleaseAt: '2026-11-21T10:00:00Z', newestLabel: 'Vol 14' }),
      ),
    ).toBe('Vinland Saga, Manga, 11 missing · 59%, new this week: Vol 14, not monitored');
    expect(
      seriesCardA11yLabel(
        s({
          contentType: 'ebook',
          volumes: 1,
          downloaded: 1,
          newestReleaseAt: '2026-11-21T10:00:00Z',
        }),
      ),
    ).toBe('Vinland Saga, eBook, On disk, new this week');
  });
});
