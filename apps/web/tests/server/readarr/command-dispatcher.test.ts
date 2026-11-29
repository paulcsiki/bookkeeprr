import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertSeries } from '@/server/db/series';
import { dispatchReadarrCommand } from '@/server/readarr/command-dispatcher';
import { listJobsByKind } from '@/server/db/jobs';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

describe('dispatchReadarrCommand', () => {
  it('RefreshAuthor enqueues metadata_hydrate for ebook series', async () => {
    const sid = await insertSeries({
      contentType: 'ebook',
      openlibraryId: 'OLa',
      status: 'releasing',
      rootPath: '/media/books/A',
      qualityProfileId: h.qpId,
      titleEnglish: 'A',
    });
    const result = await dispatchReadarrCommand('RefreshAuthor', { authorId: sid });
    expect(result.kind).toBe('enqueued');
    if (result.kind === 'enqueued') {
      expect(result.jobKind).toBe('metadata_hydrate');
      expect(result.jobId).toBeGreaterThan(0);
    }
  });

  it('RefreshAuthor enqueues comicvine_hydrate for comic series', async () => {
    const sid = await insertSeries({
      contentType: 'comic',
      comicvineId: 42,
      status: 'releasing',
      rootPath: '/media/comics/A',
      qualityProfileId: h.qpId,
      titleEnglish: 'A',
    });
    const result = await dispatchReadarrCommand('RefreshAuthor', { authorId: sid });
    expect(result.kind).toBe('enqueued');
    if (result.kind === 'enqueued') expect(result.jobKind).toBe('comicvine_hydrate');
  });

  it('AuthorSearch enqueues a release search for that series only', async () => {
    const sid = await insertSeries({
      contentType: 'ebook',
      openlibraryId: 'OLb',
      status: 'releasing',
      rootPath: '/media/books/B',
      qualityProfileId: h.qpId,
      titleEnglish: 'B',
    });
    const result = await dispatchReadarrCommand('AuthorSearch', { authorId: sid });
    expect(result.kind).toBe('enqueued');
    if (result.kind === 'enqueued') expect(result.jobKind).toBe('series_release_search');
    const jobs = await listJobsByKind('series_release_search');
    expect(jobs.map((j) => JSON.parse(j.payloadJson))).toEqual([{ seriesId: sid }]);
    expect(await listJobsByKind('missing_search')).toHaveLength(0);

    // A second command while that search is pending reuses it.
    const again = await dispatchReadarrCommand('MissingBookSearch', { authorId: sid });
    if (again.kind === 'enqueued' && result.kind === 'enqueued') {
      expect(again.jobId).toBe(result.jobId);
    } else {
      throw new Error('expected enqueued');
    }
    expect(await listJobsByKind('series_release_search')).toHaveLength(1);
  });

  it('BookSearch enqueues a series-scoped release search', async () => {
    const sid = await insertSeries({
      contentType: 'ebook',
      openlibraryId: 'OLc',
      status: 'releasing',
      rootPath: '/media/books/C',
      qualityProfileId: h.qpId,
      titleEnglish: 'C',
    });
    const result = await dispatchReadarrCommand('BookSearch', { authorId: sid });
    expect(result.kind).toBe('enqueued');
    if (result.kind === 'enqueued') expect(result.jobKind).toBe('series_release_search');
  });

  it('RescanFolders enqueues library_scan', async () => {
    const result = await dispatchReadarrCommand('RescanFolders', {});
    expect(result.kind).toBe('enqueued');
    if (result.kind === 'enqueued') expect(result.jobKind).toBe('library_scan');
  });

  it('RefreshAuthor with unknown authorId is a no-op', async () => {
    const result = await dispatchReadarrCommand('RefreshAuthor', { authorId: 99999 });
    expect(result.kind).toBe('noop');
  });

  it('RefreshAuthor with no authorId is a no-op', async () => {
    const result = await dispatchReadarrCommand('RefreshAuthor', {});
    expect(result.kind).toBe('noop');
  });

  it('Unknown command name is a no-op', async () => {
    const result = await dispatchReadarrCommand('NoSuchThing', {});
    expect(result.kind).toBe('noop');
  });
});
