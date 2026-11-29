import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { installFakeSuwayomi, type FakeSuwayomi } from '../../helpers/fake-suwayomi';
import { __resetSuwayomiForTests, type SuwayomiConnection } from '@/server/integrations/suwayomi';
import { getSeries, insertSeries, type SeriesCreate } from '@/server/db/series';
import {
  confirmLink,
  getLink,
  listLinks,
  rejectLink,
  upsertProposedLink,
} from '@/server/db/suwayomi-links';
import { MIN_PROPOSE_SCORE, proposeLinkForSeries } from '@/server/suwayomi/propose';
import { suwayomiLinkProposeDescriptor } from '@/server/jobs/kinds/suwayomi-link-propose';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import type { SeriesRow } from '@/server/db/schema';

const CONN: SuwayomiConnection = {
  baseUrl: 'http://suwayomi:4567',
  authMode: 'none',
  username: '',
  password: '',
};
const A = { id: '100', name: 'Source A' };
const B = { id: '200', name: 'Source B' };
const LOCAL = { id: '0', name: 'Local source' };

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  __resetSuwayomiForTests();
  h.cleanup();
});

async function mkSeries(over: Partial<SeriesCreate> = {}): Promise<SeriesRow> {
  const id = await insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: '/media/manga/Solo Leveling',
    qualityProfileId: h.qpId,
    titleEnglish: 'Solo Leveling',
    titleRomaji: 'Ore dake Level Up na Ken',
    totalChapters: 200,
    ...over,
  });
  return (await getSeries(id))!;
}

function fake(state: Partial<FakeSuwayomi>): ReturnType<typeof installFakeSuwayomi> {
  return installFakeSuwayomi({ search: {}, chapters: {}, ...state });
}

describe('proposeLinkForSeries', () => {
  it('respects preferred-source order: B is searched only when A has no match', async () => {
    const s = await mkSeries();
    const calls = fake({
      search: {
        '100': { 'Solo Leveling': [{ id: 1, title: 'Solo Leveling' }] },
        '200': { 'Solo Leveling': [{ id: 2, title: 'Solo Leveling' }] },
      },
      chapters: { 1: 200, 2: 200 },
    });
    expect(await proposeLinkForSeries(s, CONN, [A, B])).toBe('proposed');
    const link = await getLink(s.id);
    expect(link).toMatchObject({
      status: 'proposed',
      sourceId: '100',
      sourceName: 'Source A',
      mangaId: 1,
      mangaTitle: 'Solo Leveling',
      chapterCount: 200,
      score: 1,
    });
    expect(calls.some((c) => c.op === 'FetchSourceManga' && c.variables.source === '200')).toBe(
      false,
    );
  });

  it('falls through to B when A has no matching candidate', async () => {
    const s = await mkSeries();
    const calls = fake({
      search: {
        '100': { 'Solo Leveling': [{ id: 1, title: 'Solo Leveling: Ragnarok' }] },
        '200': { 'Solo Leveling': [{ id: 2, title: 'Solo Leveling' }] },
      },
      chapters: { 1: 50, 2: 180 },
    });
    expect(await proposeLinkForSeries(s, CONN, [A, B])).toBe('proposed');
    expect(await getLink(s.id)).toMatchObject({ sourceId: '200', mangaId: 2, chapterCount: 180 });
    // The non-matching candidate on A never had its chapters fetched.
    expect(calls.some((c) => c.op === 'FetchChapters' && c.variables.mangaId === 1)).toBe(false);
  });

  it('matches on the romaji title when the English one finds nothing', async () => {
    const s = await mkSeries();
    fake({
      search: {
        '100': {
          'Solo Leveling': [],
          'Ore dake Level Up na Ken': [{ id: 7, title: 'Ore dake Level Up na Ken' }],
        },
      },
      chapters: { 7: 200 },
    });
    expect(await proposeLinkForSeries(s, CONN, [A])).toBe('proposed');
    expect(await getLink(s.id)).toMatchObject({
      mangaId: 7,
      mangaTitle: 'Ore dake Level Up na Ken',
    });
  });

  it('proposes nothing when no candidate title matches', async () => {
    const s = await mkSeries();
    fake({
      search: {
        '100': {
          'Solo Leveling': [{ id: 1, title: 'Solo Leveling Ragnarok' }],
          'Ore dake Level Up na Ken': [{ id: 2, title: 'Ore dake Level Up na Ken Gaiden' }],
        },
      },
      chapters: { 1: 200, 2: 200 },
    });
    expect(await proposeLinkForSeries(s, CONN, [A])).toBe('no-match');
    expect(await getLink(s.id)).toBeNull();
  });

  it('proposes nothing when the best match scores below the threshold', async () => {
    const s = await mkSeries({ totalChapters: 200 });
    fake({
      search: { '100': { 'Solo Leveling': [{ id: 1, title: 'Solo Leveling' }] } },
      // 10 of 200 chapters: score 0.05 < MIN_PROPOSE_SCORE.
      chapters: { 1: 10 },
    });
    expect(10 / 200).toBeLessThan(MIN_PROPOSE_SCORE);
    expect(await proposeLinkForSeries(s, CONN, [A])).toBe('no-match');
    expect(await getLink(s.id)).toBeNull();
  });

  it('picks the match whose chapter count is closest to the series total', async () => {
    const s = await mkSeries({ totalChapters: 200 });
    fake({
      search: {
        '100': {
          'Solo Leveling': [
            { id: 1, title: 'Solo Leveling' },
            { id: 2, title: 'SOLO LEVELING' },
          ],
        },
      },
      chapters: { 1: 60, 2: 190 },
    });
    expect(await proposeLinkForSeries(s, CONN, [A])).toBe('proposed');
    const link = await getLink(s.id);
    expect(link?.mangaId).toBe(2);
    expect(link?.score).toBeCloseTo(1 - 10 / 200);
  });

  it('takes the first match with score 1 when the series total is unknown', async () => {
    const s = await mkSeries({ totalChapters: null });
    const calls = fake({
      search: {
        '100': {
          'Solo Leveling': [
            { id: 1, title: 'Solo Leveling' },
            { id: 2, title: 'Solo Leveling' },
          ],
        },
      },
      chapters: { 1: 3, 2: 300 },
    });
    expect(await proposeLinkForSeries(s, CONN, [A])).toBe('proposed');
    expect(await getLink(s.id)).toMatchObject({ mangaId: 1, score: 1, chapterCount: 3 });
    // Only the chosen candidate's chapters are fetched.
    expect(calls.filter((c) => c.op === 'FetchChapters').map((c) => c.variables.mangaId)).toEqual([
      1,
    ]);
  });

  it('never searches the Local source', async () => {
    const s = await mkSeries();
    const calls = fake({
      search: { '100': { 'Solo Leveling': [{ id: 1, title: 'Solo Leveling' }] } },
      chapters: { 1: 200 },
    });
    expect(await proposeLinkForSeries(s, CONN, [LOCAL, A])).toBe('proposed');
    expect(calls.some((c) => c.variables.source === '0')).toBe(false);
  });

  it('skips a source that returns a GraphQL error and continues', async () => {
    const s = await mkSeries();
    fake({
      search: { '200': { 'Solo Leveling': [{ id: 2, title: 'Solo Leveling' }] } },
      chapters: { 2: 200 },
      graphqlErrorSources: new Set(['100']),
    });
    expect(await proposeLinkForSeries(s, CONN, [A, B])).toBe('proposed');
    expect((await getLink(s.id))?.sourceId).toBe('200');
  });

  it('throws when Suwayomi is unreachable (no row written)', async () => {
    const s = await mkSeries();
    fake({ unreachable: true });
    await expect(proposeLinkForSeries(s, CONN, [A])).rejects.toMatchObject({
      code: 'unreachable',
    });
    expect(await getLink(s.id)).toBeNull();
  });

  it('skips confirmed and rejected series without contacting Suwayomi', async () => {
    const confirmed = await mkSeries();
    const rejected = await mkSeries({ titleEnglish: 'Other', rootPath: '/m/o' });
    const target = {
      sourceId: '100',
      sourceName: 'Source A',
      mangaId: 9,
      mangaTitle: 'x',
      mangaUrl: '/x',
      thumbnailUrl: null,
      chapterCount: 1,
    };
    await confirmLink(confirmed.id, target);
    await upsertProposedLink({ ...target, seriesId: rejected.id, score: 0.5 });
    await rejectLink(rejected.id);
    const calls = fake({});
    expect(await proposeLinkForSeries(confirmed, CONN, [A])).toBe('skipped');
    expect(await proposeLinkForSeries(rejected, CONN, [A])).toBe('skipped');
    expect(calls).toHaveLength(0);
    expect((await getLink(rejected.id))?.status).toBe('rejected');
  });

  it('skips non-manga/comic series', async () => {
    const s = await mkSeries({ contentType: 'light_novel' });
    const calls = fake({});
    expect(await proposeLinkForSeries(s, CONN, [A])).toBe('skipped');
    expect(calls).toHaveLength(0);
  });
});

describe('suwayomi_link_propose job', () => {
  async function configure(): Promise<void> {
    await suwayomiSetting.set({
      enabled: true,
      baseUrl: 'http://suwayomi:4567',
      authMode: 'none',
      username: '',
      password: '',
      preferredSources: [A],
      maxEnqueuePerSeriesPerCycle: 5,
      maxConcurrentDownloads: 3,
    });
  }

  it('all: proposes for every monitored manga/comic series', async () => {
    await configure();
    const one = await mkSeries();
    const unmonitored = await mkSeries({ monitoring: 'none', rootPath: '/m/u' });
    const novel = await mkSeries({ contentType: 'light_novel', rootPath: '/m/n' });
    fake({
      search: { '100': { 'Solo Leveling': [{ id: 1, title: 'Solo Leveling' }] } },
      chapters: { 1: 200 },
    });
    const r = await suwayomiLinkProposeDescriptor.handler({ all: true }, 1);
    expect(r).toMatchObject({ proposed: 1, error: null });
    expect((await getLink(one.id))?.status).toBe('proposed');
    expect(await getLink(unmonitored.id)).toBeNull();
    expect(await getLink(novel.id)).toBeNull();
  });

  it('seriesId: proposes for that series', async () => {
    await configure();
    const s = await mkSeries();
    fake({
      search: { '100': { 'Solo Leveling': [{ id: 1, title: 'Solo Leveling' }] } },
      chapters: { 1: 200 },
    });
    const r = await suwayomiLinkProposeDescriptor.handler({ seriesId: s.id }, 1);
    expect(r).toMatchObject({ proposed: 1, noMatch: 0, skipped: 0, error: null });
  });

  it('ends the run with an error result when Suwayomi is unreachable', async () => {
    await configure();
    await mkSeries();
    await mkSeries({ titleEnglish: 'Two', rootPath: '/m/2' });
    const calls = fake({ unreachable: true });
    const r = await suwayomiLinkProposeDescriptor.handler({ all: true }, 1);
    expect(r.error).toMatch(/unreachable/i);
    expect(r.proposed).toBe(0);
    expect(await listLinks()).toHaveLength(0);
    expect(calls).toHaveLength(0); // the fetcher threw before recording
  });

  it('is a no-op when Suwayomi is not configured', async () => {
    await mkSeries();
    const calls = fake({});
    const r = await suwayomiLinkProposeDescriptor.handler({ all: true }, 1);
    expect(r).toMatchObject({ proposed: 0, error: 'not-configured' });
    expect(calls).toHaveLength(0);
  });
});
