import { redirect } from 'next/navigation';
import { Cards, PageHead } from '@/components/settings/ui';
import { getActor } from '@/server/auth/get-actor';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { ImportEntryCard } from './ImportEntryCard';

export const dynamic = 'force-dynamic';

/**
 * Settings entry point for importing files already on disk. There is one
 * import flow: the Library import page, which scans the library folders or a
 * folder you point it at.
 */
export default async function ScanPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/library/scan');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  return (
    <>
      <PageHead
        title="Import from disk"
        desc="Add files you already have. Library import finds files bookkeeprr does not track yet, in your library folders or any folder you point it at, suggests a match for each title, and adds them when you confirm."
      />
      <Cards>
        <ImportEntryCard />
      </Cards>
    </>
  );
}
