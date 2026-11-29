import { getUser } from '@/server/db/users';
import { getSeries } from '@/server/db/series';
import type { SeriesRow } from '@/server/db/schema';
import { authenticateForGate, type AdminContext } from './require-admin';

/** True when `user` may change or delete `series`: an admin, or the user who added it. */
export function canManageSeries(
  user: { id: number; role: string } | null,
  series: Pick<SeriesRow, 'addedByUserId'>,
): boolean {
  if (user === null) return false;
  return (
    user.role === 'admin' || (series.addedByUserId != null && series.addedByUserId === user.id)
  );
}

/**
 * Gate a series-management route (PATCH / DELETE / refresh metadata): admins,
 * plus the member who added the series. Series added before this was tracked
 * (no `addedByUserId`) stay admin only. 401 = not a logged-in user (the system
 * X-Api-Key is not a user); 403 = a member who did not add it (clients must not
 * sign out on it). A missing series passes for admins (the route answers 404)
 * and is 403 for members, so membership cannot be probed.
 */
export async function requireSeriesManager(
  req: Request,
  seriesId: number,
): Promise<AdminContext | { status: number; message: string }> {
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return { status: 401, message: 'Unauthorized' };
  }
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) return { status: 401, message: 'Unauthorized' };
  if (user.role === 'admin') return { user, auth };
  const series = await getSeries(seriesId);
  if (series === null || !canManageSeries(user, series)) {
    return { status: 403, message: 'Forbidden' };
  }
  return { user, auth };
}
