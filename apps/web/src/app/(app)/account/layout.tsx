import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { getUser, isLastEnabledAdmin } from '@/server/db/users';
import { AccountMeProvider, type AccountMe } from './account-me';
import { AccountRail } from './components/AccountRail';
import { avatarUrlFor } from '@/lib/avatar-url';

export const dynamic = 'force-dynamic';

/**
 * Account shell: a sticky left rail (user card + section links) beside the
 * page content; below `lg` a select replaces the rail. The signed-in user is
 * loaded here once and shared with every account page.
 */
export default async function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/account');
  const user = await getUser(actor.userId);
  if (user === null) redirect('/login?next=/account');

  const me: AccountMe = {
    id: user.id,
    username: user.username,
    email: user.email ?? null,
    displayName: user.displayName ?? null,
    role: user.role,
    avatarUrl: avatarUrlFor(user),
    authSource: user.authSource,
    hasPassword: user.passwordHash !== null,
    totpEnabledAt: user.totpEnabledAt ? user.totpEnabledAt.getTime() : null,
    soleAdmin: await isLastEnabledAdmin(user),
    createdAt: user.createdAt.getTime(),
  };

  return (
    <AccountMeProvider me={me}>
      <div className="mx-auto flex w-full max-w-[1680px] flex-col pb-24 pt-2 lg:flex-row lg:gap-8">
        <AccountRail />
        <div className="min-w-0 flex-1">
          <div className="mx-auto max-w-[1120px]">{children}</div>
        </div>
      </div>
    </AccountMeProvider>
  );
}
