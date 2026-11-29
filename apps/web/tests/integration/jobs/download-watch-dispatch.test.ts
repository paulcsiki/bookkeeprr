import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload, getDownload } from '@/server/db/downloads';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { qbtWatchDescriptor } from '@/server/jobs/kinds/qbt-watch';
import { listJobsByKind } from '@/server/db/jobs';
import { __setDownloadClientForTests, type DownloadClient } from '@/server/download-clients';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';

let h: SeedHandle;

async function seedRelease(guid: string): Promise<number> {
  return upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: guid,
    seriesId: h.seriesId,
    title: guid,
    link: 'magnet:?xt=urn:btih:abc',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
}

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  __resetQbtForTests();
});

afterEach(() => {
  __setDownloadClientForTests('suwayomi', null);
  h.cleanup();
});

describe('qbt_watch dispatch across download clients', () => {
  it('a throwing client is recorded in errors and the other clients still run', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    const qbtId = await insertDownload({
      releaseId: await seedRelease('q1'),
      client: 'qbittorrent',
      clientRef: 'abc123',
      status: 'downloading',
    });
    const suwaId = await insertDownload({
      releaseId: await seedRelease('s1'),
      client: 'suwayomi',
      clientRef: '42',
      status: 'downloading',
    });

    const fakeSuwayomi: DownloadClient = {
      kind: 'suwayomi',
      isConfigured: async () => true,
      poll: async () => {
        throw new Error('suwayomi unreachable');
      },
      remove: async () => {},
      fetchPayload: async () => ({ kind: 'gone', reason: 'n/a' }),
    };
    __setDownloadClientForTests('suwayomi', fakeSuwayomi);

    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          JSON.stringify([
            {
              hash: 'abc123',
              name: 'x',
              state: 'stalledUP',
              progress: 1,
              category: 'bookkeeprr-manga',
              tags: '',
              save_path: '/x',
              size: 100,
              completed: 100,
            },
          ]),
      };
    });

    const result = await qbtWatchDescriptor.handler({}, 0);

    expect((await getDownload(qbtId))?.status).toBe('completed');
    expect((await listJobsByKind('import')).length).toBe(1);
    expect((await getDownload(suwaId))?.status).toBe('downloading');
    expect(result.importsEnqueued).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ client: 'suwayomi' });
  });
});
