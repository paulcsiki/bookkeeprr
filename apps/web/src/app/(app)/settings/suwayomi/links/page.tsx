import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getSessionByToken } from '@/server/db/sessions';
import { getUser } from '@/server/db/users';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { PendingLinksList } from './PendingLinksList';

export const dynamic = 'force-dynamic';

/**
 * Suwayomi links review (stable route `/settings/suwayomi/links`, linked from
 * the dashboard and the settings rail): suggestions, broken links, linked and
 * not-linked series.
 */
export default async function SuwayomiLinksPage(): Promise<React.JSX.Element> {
  const jar = await cookies();
  const token = jar.get('bookkeeprr_session')?.value ?? null;
  if (token === null) redirect('/login?next=/settings/suwayomi/links');
  const session = await getSessionByToken(token);
  if (session === null) redirect('/login?next=/settings/suwayomi/links');
  const user = await getUser(session.userId);
  if (user === null || user.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);

  const configured = isSuwayomiConfigured(await suwayomiSetting.get());
  return <PendingLinksList configured={configured} />;
}
