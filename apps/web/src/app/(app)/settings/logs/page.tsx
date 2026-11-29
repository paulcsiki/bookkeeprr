import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { listLogFiles } from '@/server/audit/log-files';
import { visibilityRetentionSetting } from '@/server/db/settings/visibility-retention';
import { LogFilesViewer } from './LogFilesViewer';

export const dynamic = 'force-dynamic';

export default async function SettingsLogsPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/logs');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);

  const [files, retention] = await Promise.all([listLogFiles(), visibilityRetentionSetting.get()]);

  return <LogFilesViewer initialFiles={files} retentionDays={retention.logRetentionDays} />;
}
