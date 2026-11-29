import { redirect } from 'next/navigation';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { getActor } from '@/server/auth/get-actor';
import { PageHead } from '@/components/settings/ui';
import { NotificationsForm } from './NotificationsForm';

export const dynamic = 'force-dynamic';

export default async function NotificationsSettingsPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/notifications');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  return (
    <>
      <PageHead
        title="Notifications"
        desc="Get a message on Discord or any Apprise endpoint when things are grabbed, imported or go wrong."
      />
      <NotificationsForm />
    </>
  );
}
