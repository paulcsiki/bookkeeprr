import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { PageHead } from '@/components/settings/ui';
import { ApiKeyCard } from './ApiKeyCard';

export const dynamic = 'force-dynamic';

export default async function ApiSettingsPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/api');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  return (
    <>
      <PageHead
        title="API access"
        desc={
          <>
            One key for scripts and Readarr-compatible apps. Once a key exists, every{' '}
            <span className="font-mono text-foreground">/api/*</span> request must send it as{' '}
            <span className="font-mono text-foreground">X-Api-Key</span>. The web app and mobile app
            use your sign-in instead.
          </>
        }
      />
      <ApiKeyCard />
    </>
  );
}
