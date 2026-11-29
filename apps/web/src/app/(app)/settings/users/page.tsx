import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getSessionByToken } from '@/server/db/sessions';
import { getUser, listUsers } from '@/server/db/users';
import Link from 'next/link';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/settings/ui';
import { UsersList } from './UsersList';
import { avatarUrlFor } from '@/lib/avatar-url';

export const dynamic = 'force-dynamic';

export default async function UsersSettingsPage(): Promise<React.JSX.Element> {
  const jar = await cookies();
  const token = jar.get('bookkeeprr_session')?.value ?? null;
  if (token === null) redirect('/login?next=/settings/users');
  const session = await getSessionByToken(token);
  if (session === null) redirect('/login?next=/settings/users');
  const user = await getUser(session.userId);
  if (user === null || user.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);

  const users = await listUsers();
  const safeUsers = users.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName ?? null,
    // Custom avatar served via the avatar endpoint; null falls back to initials.
    avatarUrl: avatarUrlFor(u),
    role: u.role,
    mustChangePassword: u.mustChangePassword,
    disabled: u.disabled,
    authSource: u.authSource,
    totpEnabledAt: u.totpEnabledAt instanceof Date ? u.totpEnabledAt.toISOString() : null,
    createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
    lastLoginAt: u.lastLoginAt instanceof Date ? u.lastLoginAt.toISOString() : null,
  }));

  return (
    <>
      <PageHead
        title="Users"
        desc="Who can sign in. The last active admin can't be demoted, disabled or deleted."
        actions={
          <Button asChild>
            <Link href="/settings/users/new">
              <UserPlus aria-hidden /> Add user
            </Link>
          </Button>
        }
      />
      <UsersList initial={safeUsers} currentUserId={user.id} />
    </>
  );
}
