import { cookies } from 'next/headers';
import { SettingsNav, SettingsPagePicker } from '@/components/shell/SettingsNav';
import { SettingsContent } from '@/components/shell/SettingsContent';
import { getSessionByToken } from '@/server/db/sessions';
import { getUser } from '@/server/db/users';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';

export const dynamic = 'force-dynamic';

async function viewer(): Promise<{ isAdmin: boolean; suwayomiConfigured: boolean }> {
  const token = (await cookies()).get('bookkeeprr_session')?.value ?? null;
  const session = token ? await getSessionByToken(token) : null;
  const user = session ? await getUser(session.userId) : null;
  const isAdmin = user?.role === 'admin';
  const suwayomiConfigured = isAdmin && isSuwayomiConfigured(await suwayomiSetting.get());
  return { isAdmin, suwayomiConfigured };
}

/**
 * Settings shell: a sticky left rail of grouped pages with a "Find a setting"
 * filter (a grouped page picker below `lg`) and the content column. Wraps
 * every /settings/* route.
 */
export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const v = await viewer();
  return (
    <div className="mx-auto flex w-full max-w-[1680px] gap-8 pb-10">
      <SettingsNav isAdmin={v.isAdmin} suwayomiConfigured={v.suwayomiConfigured} />
      <div className="min-w-0 flex-1">
        <SettingsPagePicker isAdmin={v.isAdmin} />
        <SettingsContent>{children}</SettingsContent>
      </div>
    </div>
  );
}
