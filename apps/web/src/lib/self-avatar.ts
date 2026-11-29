import { colorFromSeed } from '@bookkeeprr/ui';
import { avatarEmailFor, type AvatarEmailIdentity } from './avatar-email';

type SelfIdentity = AvatarEmailIdentity;

/**
 * One colour for the signed-in user everywhere they see themselves (account
 * menu, account rail, Profile). Seeded by the username, which never changes
 * and never depends on whether an email is set, so the colour cannot drift
 * between surfaces when the email is added, edited or missing.
 */
export function selfAvatarVariant(me: SelfIdentity): 1 | 2 | 3 | 4 | 5 {
  return colorFromSeed(me.username);
}

/**
 * The email used for the Gravatar lookup: the shared `avatarEmailFor` rule (the
 * profile page uses the same one), else a placeholder.
 */
export function selfAvatarEmail(me: SelfIdentity): string {
  return avatarEmailFor(me) ?? `${me.username}@local`;
}
