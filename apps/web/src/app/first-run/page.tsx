import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getSessionByToken } from '@/server/db/sessions';
import { getUser } from '@/server/db/users';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { countUsers } from '@/server/db/users';
import { resolveFirstRunPaths } from '@/server/first-run/paths';
import { OnboardingStage } from './OnboardingStage';
import { setupTokenRequired } from '@/server/first-run/setup-token';

export const dynamic = 'force-dynamic';

export default async function FirstRunPage(): Promise<React.JSX.Element> {
  if (await firstRunCompleteSetting.get()) redirect('/library');

  const userCount = await countUsers();
  const qbt = await qbtConnectionSetting.get();
  const suwayomi = await suwayomiSetting.get();
  const paths = await resolveFirstRunPaths();

  // Reload mid-wizard: name the admin this browser signed in as, if any.
  let adminName: string | null = null;
  if (userCount > 0) {
    const token = (await cookies()).get('bookkeeprr_session')?.value ?? null;
    const session = token === null ? null : await getSessionByToken(token);
    if (session !== null && session.expiresAt > new Date()) {
      adminName = (await getUser(session.userId))?.username ?? null;
    }
  }

  return (
    <OnboardingStage
      adminExists={userCount > 0}
      setupTokenRequired={setupTokenRequired()}
      adminName={adminName}
      paths={paths}
      qbtInitial={{
        host: qbt.host,
        port: qbt.port,
        username: qbt.username,
        password: qbt.password.length > 0 ? '****' : '',
        useHttps: qbt.useHttps,
      }}
      suwayomiInitial={{
        ...suwayomi,
        password: suwayomi.password.length > 0 ? '****' : '',
      }}
      suwayomiSaved={isSuwayomiConfigured(suwayomi)}
    />
  );
}
