/**
 * The one rule for "which email picks this user's Gravatar", shared by the
 * signed-in user's own surfaces (account menu, Profile) and the profile page so
 * they never disagree. Pure: safe on the server and in the client bundle.
 */

export type AvatarEmailIdentity = {
  username: string;
  email?: string | null;
  authSource?: 'local' | 'oidc' | 'forward_auth';
};

/** True when a sign-in name is an email address (new local accounts). */
export function isEmailLike(s: string): boolean {
  return /^[^\s@]+@[^\s@]+$/.test(s.trim());
}

/**
 * Local accounts whose sign-in name is an email use that (it is the email they
 * see on Profile). Everyone else (legacy local accounts with a plain sign-in
 * name, SSO and proxy accounts) uses `users.email`. Null when there is none.
 */
export function avatarEmailFor(u: AvatarEmailIdentity): string | null {
  const local = u.authSource === undefined || u.authSource === 'local';
  if (local && isEmailLike(u.username)) return u.username.trim();
  const email = u.email?.trim();
  return email !== undefined && email.length > 0 ? email : null;
}
