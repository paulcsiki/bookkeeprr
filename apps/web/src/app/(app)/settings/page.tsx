import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { NON_ADMIN_SETTINGS_HOME, SETTINGS_HOME } from '@/components/shell/settings-nav';

export const dynamic = 'force-dynamic';

// Settings has no standalone landing: the left rail is the navigation. Each
// viewer opens on the first page they may see.
export default async function SettingsPage(): Promise<never> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings');
  redirect(actor.role === 'admin' ? SETTINGS_HOME : NON_ADMIN_SETTINGS_HOME);
}
