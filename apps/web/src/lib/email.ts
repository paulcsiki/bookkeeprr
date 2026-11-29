/**
 * The shared account email rule (see @bookkeeprr/logic email.ts), re-exported
 * for the web app. Used by:
 * - forms: first-run account step, Settings > Users > Add user, Account >
 *   Profile email (legacy accounts);
 * - routes: PATCH /api/auth/me/profile and POST /api/auth/register-first-admin
 *   (+ the mobile /api/mobile/auth/register-first-admin), which reject what
 *   the rule rejects.
 * POST /api/users only applies the 64-character cap (EMAIL_MAX_LENGTH): older
 * installs have non-email sign-in names, so it keeps accepting them.
 */
export { EMAIL_MAX_LENGTH, emailProblem, isValidEmail } from '@bookkeeprr/logic';
