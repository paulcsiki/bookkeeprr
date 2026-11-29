import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionByToken } from '@/server/db/sessions';

export const dynamic = 'force-dynamic';

/** `/profile` opens your own profile (the only one you can see). */
export default async function OwnProfileRedirect(): Promise<never> {
  const jar = await cookies();
  const token = jar.get('bookkeeprr_session')?.value ?? null;
  const session = token === null ? null : await getSessionByToken(token);
  if (session === null) redirect('/login?next=/profile');
  redirect(`/profile/${session.userId}`);
}
