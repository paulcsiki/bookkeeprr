import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { isContentType, type ContentType } from '@/server/content-type';
import { getAllNamingTemplates } from '@/server/db/settings/naming';
import { getLibraryDir } from '@/server/content-type/paths';
import { PageHead } from '@/components/settings/ui';
import { NamingForm } from './NamingForm';

export const dynamic = 'force-dynamic';

type Props = {
  searchParams: Promise<{ contentType?: string }>;
};

export default async function NamingSettingsPage({
  searchParams,
}: Props): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/naming');
  const isAdmin = actor.role === 'admin';
  const sp = await searchParams;
  const requested = sp.contentType;
  if (requested !== undefined && !isContentType(requested)) {
    redirect('/settings/naming');
  }
  const contentType: ContentType = isContentType(requested) ? requested : 'manga';
  const [templates, libraryRoot] = await Promise.all([
    getAllNamingTemplates(contentType),
    getLibraryDir(contentType),
  ]);
  return (
    <>
      <PageHead
        title="Naming"
        desc={
          <>
            How folders and files are named when something is imported. Tokens like{' '}
            <code className="font-mono text-foreground">{'{series_title}'}</code> and{' '}
            <code className="font-mono text-foreground">{'{volume:00}'}</code> render at import
            time. Changes apply to new imports.
          </>
        }
      />
      <NamingForm
        key={contentType}
        initial={templates}
        contentType={contentType}
        libraryRoot={libraryRoot}
        readOnly={!isAdmin}
      />
    </>
  );
}
