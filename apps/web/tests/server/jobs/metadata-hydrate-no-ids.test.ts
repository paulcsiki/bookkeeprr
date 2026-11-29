import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import * as anilist from '@/server/integrations/anilist/client';
import { insertSeries } from '@/server/db/series';
import { metadataHydrateDescriptor } from '@/server/jobs/kinds/metadata-hydrate';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  vi.restoreAllMocks();
});
afterEach(() => h.cleanup());

describe('metadata_hydrate for a series with no provider ids', () => {
  it('skips without throwing and without calling AniList', async () => {
    const spy = vi.spyOn(anilist, 'getManga');
    const id = await insertSeries({
      contentType: 'manga',
      status: 'releasing',
      rootPath: '/media/manga/Source Only',
      qualityProfileId: h.qpId,
      titleEnglish: 'Source Only',
      anilistId: null,
      malId: null,
    });
    const result = await metadataHydrateDescriptor.handler({ seriesId: id }, 1);
    expect(result).toEqual({ volumesAdded: 0 });
    expect(spy).not.toHaveBeenCalled();
  });
});
