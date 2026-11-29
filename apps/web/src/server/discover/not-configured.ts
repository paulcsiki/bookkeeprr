import type { ContentType } from '@/server/content-type';
import { comicVineApiKeySetting, isComicVineConfigured } from '@/server/db/settings/comicvine';
import { flaresolverrSetting, isFlaresolverrConfigured } from '@/server/db/settings/flaresolverr';
import { googleBooksApiKeySetting } from '@/server/db/settings/googlebooks';
import { isMalConfigured, malClientIdSetting } from '@/server/db/settings/mal';
import type { SearchProviders } from '@/server/db/settings/search-providers';

/** A search provider that is switched on but cannot be used until it is set up. */
export type NotConfiguredProvider = {
  provider: 'comicvine' | 'mal' | 'googlebooks' | 'novelupdates';
  contentType: ContentType;
  /** Web settings page where the provider is set up. */
  settingsPath: string;
};

const METADATA_SETTINGS = '/settings/metadata';

/**
 * The providers a search over `contentType` would use that are not set up:
 * ComicVine and Google Books without an API key, MyAnimeList without a client
 * id, and NovelUpdates without FlareSolverr (Cloudflare blocks a direct
 * fetch). Search skips them, and clients show a one-line "not configured" hint
 * with a settings link instead of an outage notice.
 */
export async function unconfiguredProviders(
  contentType: ContentType | 'all',
  providers: SearchProviders,
): Promise<NotConfiguredProvider[]> {
  const wants = (ct: ContentType): boolean => contentType === 'all' || contentType === ct;
  const [cvKey, gbKey, malId, flare] = await Promise.all([
    comicVineApiKeySetting.get(),
    googleBooksApiKeySetting.get(),
    malClientIdSetting.get(),
    flaresolverrSetting.get(),
  ]);
  const out: NotConfiguredProvider[] = [];
  if (wants('manga') && providers.mal && !isMalConfigured(malId)) {
    out.push({ provider: 'mal', contentType: 'manga', settingsPath: METADATA_SETTINGS });
  }
  if (wants('light_novel') && providers.novelupdates && !isFlaresolverrConfigured(flare)) {
    out.push({
      provider: 'novelupdates',
      contentType: 'light_novel',
      settingsPath: '/settings/flaresolverr',
    });
  }
  if (wants('comic') && providers.comicvine && !isComicVineConfigured(cvKey)) {
    out.push({ provider: 'comicvine', contentType: 'comic', settingsPath: METADATA_SETTINGS });
  }
  if (wants('ebook') && providers.openlibrary && gbKey.length === 0) {
    out.push({ provider: 'googlebooks', contentType: 'ebook', settingsPath: METADATA_SETTINGS });
  }
  return out;
}
