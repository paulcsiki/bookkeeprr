import { redirect } from 'next/navigation';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { getActor } from '@/server/auth/get-actor';
import { searchProvidersSetting } from '@/server/db/settings/search-providers';
import { comicVineApiKeySetting } from '@/server/db/settings/comicvine';
import { googleBooksApiKeySetting } from '@/server/db/settings/googlebooks';
import { malClientIdSetting, isMalConfigured } from '@/server/db/settings/mal';
import { nytApiKeySetting } from '@/server/db/settings/nyt';
import { flaresolverrSetting } from '@/server/db/settings/flaresolverr';
import { discoverTrendingSourceSetting } from '@/server/db/settings/discover';
import { MetadataSourcesForm } from './MetadataSourcesForm';

export const dynamic = 'force-dynamic';

/** Every metadata source, its key and the Discover trending source on one page. */
export default async function MetadataSourcesPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/metadata');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  const [providers, comicVine, googleBooks, malClientId, nyt, flaresolverr, trending] =
    await Promise.all([
      searchProvidersSetting.get(),
      comicVineApiKeySetting.get(),
      googleBooksApiKeySetting.get(),
      malClientIdSetting.get(),
      nytApiKeySetting.get(),
      flaresolverrSetting.get(),
      discoverTrendingSourceSetting.get(),
    ]);
  // Secrets never reach the client: only whether each one is stored.
  return (
    <MetadataSourcesForm
      initial={{
        providers,
        stored: {
          comicvine: comicVine.length > 0,
          googlebooks: googleBooks.length > 0,
          mal: isMalConfigured(malClientId),
          nyt: nyt.length > 0,
        },
        flaresolverrUrl: flaresolverr.url,
        trending,
      }}
    />
  );
}
