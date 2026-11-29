import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { Cards, MemberReadOnly, PageHead } from '@/components/settings/ui';
import { AudiobookshelfCard } from './AudiobookshelfCard';
import { CalibreCard } from './CalibreCard';

export const dynamic = 'force-dynamic';

export default async function LibrarySyncSettingsPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/library-sync');
  const isAdmin = actor.role === 'admin';
  return (
    <>
      <PageHead
        title="Library sync"
        desc="After an import, tell your reading apps to rescan so new books show up right away."
      />
      <MemberReadOnly readOnly={!isAdmin}>
        <Cards>
          <AudiobookshelfCard />
          <CalibreCard />
        </Cards>
      </MemberReadOnly>
    </>
  );
}
