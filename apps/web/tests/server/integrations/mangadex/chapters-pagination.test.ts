import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../../integration/helpers/seed';
import { __resetMdForTests } from '@/server/integrations/mangadex/client';
import { enqueueJob } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import { mangadexChapterSyncDescriptor } from '@/server/jobs/kinds/mangadex-chapter-sync';
import { listChaptersBySeries } from '@/server/db/chapters';
import { updateSeriesMetadata } from '@/server/db/series';

const TOTAL = 237;
// The fake MangaDex serves at most 100 rows per page, like a capped feed.
const SERVER_PAGE = 100;

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ anilistId: 105778 });
  __resetMdForTests();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Math.min(Number(url.searchParams.get('limit') ?? SERVER_PAGE), SERVER_PAGE);
      const data = [];
      for (let n = offset + 1; n <= Math.min(offset + limit, TOTAL); n++) {
        data.push({
          id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
          type: 'chapter',
          attributes: {
            chapter: String(n),
            // Volume 1 only for the first 10 chapters; others have no volume.
            volume: n <= 10 ? '1' : null,
            title: `Ch ${n}`,
            publishAt: '2020-01-01T00:00:00+00:00',
            translatedLanguage: 'en',
          },
        });
      }
      return new Response(JSON.stringify({ result: 'ok', data, total: TOTAL, offset, limit }), {
        status: 200,
      });
    }),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await h.cleanup();
});

describe('mangadex_chapter_sync pagination', () => {
  it('reads every chapter across pages and links volumes', async () => {
    await updateSeriesMetadata(h.seriesId, { mangadexId: 'uuid-1' });
    await enqueueJob('mangadex_chapter_sync', { seriesId: h.seriesId });
    expect(await runOnce(mangadexChapterSyncDescriptor)).toBe('ran');

    const rows = await listChaptersBySeries(h.seriesId);
    expect(rows).toHaveLength(TOTAL);
    const withVolume = rows.filter((c) => c.volumeId != null).length;
    expect(withVolume).toBe(10);
  });
});
