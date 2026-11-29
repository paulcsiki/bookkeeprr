import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Cards, PageHead } from '@/components/settings/ui';
import { indexerSecretView, listIndexers, type IndexerKind } from '@/server/db/indexers';
import { prowlarrConnectionSetting } from '@/server/db/settings/prowlarr';
import { IndexersList } from './IndexersList';
import { ProwlarrCard } from './ProwlarrCard';

export const dynamic = 'force-dynamic';

export default async function IndexersPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/indexers');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  const [indexers, prowlarr] = await Promise.all([listIndexers(), prowlarrConnectionSetting.get()]);
  return (
    <>
      <PageHead
        title="Indexers"
        desc="Where bookkeeprr looks for releases. Disabled indexers are skipped by RSS polls and interactive searches."
        actions={
          <Button asChild className="rounded-lg font-semibold">
            <Link href="/settings/indexers/new">
              <Plus aria-hidden />
              Add indexer
            </Link>
          </Button>
        }
      />
      <Cards>
        <ProwlarrCard initialUrl={prowlarr.url} hasKey={prowlarr.apiKey.length > 0} />
        <IndexersList
          initial={indexers
            // The Suwayomi row is managed by the Suwayomi settings, not here.
            .filter((i) => i.kind !== 'suwayomi')
            // Secrets never reach the browser: only whether one is stored.
            .map((i) => ({
              id: i.id,
              kind: i.kind,
              name: i.name,
              baseUrl: i.baseUrl,
              enabled: i.enabled,
              ...indexerSecretView(i.configJson, i.kind as IndexerKind),
              lastRssAt: i.lastRssAt?.toISOString() ?? null,
            }))}
        />
      </Cards>
    </>
  );
}
