/**
 * The URL a client loads a user's avatar from, or null when none is set.
 *
 * The path is always `/api/auth/me/avatar/{id}` (the unversioned form keeps
 * working), but the avatar route answers with a long cache lifetime, so the URL
 * carries `?v=<avatarUpdatedAt epoch ms>`: a new upload changes it and makes
 * clients refetch. It is a stamp of the avatar alone, not of the account, so
 * signing in or editing the account neither busts the cache nor shows other
 * members when someone last signed in.
 */
export function avatarUrlFor(user: {
  id: number;
  avatarPath: string | null;
  avatarUpdatedAt: Date | null;
}): string | null {
  if (user.avatarPath == null) return null;
  return `/api/auth/me/avatar/${user.id}?v=${user.avatarUpdatedAt?.getTime() ?? 0}`;
}
