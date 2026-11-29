import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { queryAuditEvents } from '@/server/db/audit';
import { visibilityRetentionSetting } from '@/server/db/settings/visibility-retention';
import { PageHead } from '@/components/settings/ui';
import { AuditEventsTable } from './AuditEventsTable';
import { AUDIT_PAGE_SIZE } from './metadata';

export const dynamic = 'force-dynamic';

export default async function SettingsAuditPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/audit');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);

  const [{ rows, total }, retention] = await Promise.all([
    queryAuditEvents({}, { limit: AUDIT_PAGE_SIZE, offset: 0 }),
    visibilityRetentionSetting.get(),
  ]);

  return (
    <>
      <PageHead
        title="Audit log"
        desc={`An append-only record of sign-ins and admin changes. Events are kept for ${retention.auditRetentionDays} days (see Housekeeping).`}
      />
      <AuditEventsTable initialRows={rows} initialTotal={total} />
    </>
  );
}
