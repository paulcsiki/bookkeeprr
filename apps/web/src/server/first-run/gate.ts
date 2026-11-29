import { countUsers } from '@/server/db/users';
import { requireAdmin } from '@/server/auth/require-admin';
import { SETUP_TOKEN_MESSAGE, presentedSetupToken, setupTokenMatches } from './setup-token';

/**
 * Gate the first-run wizard's write and probe routes (media-root, check-paths,
 * complete). They stay open only while no account exists: the wizard's first
 * screens run before the admin is created. Once any account exists the
 * wizard runs signed in as that admin (register-first-admin hands back a
 * session cookie or a mobile Bearer token), so the routes require an admin;
 * otherwise anyone could repoint the media root of a running install.
 *
 * Returns `null` when allowed, else the 401/403 to send as `{ message }`.
 */
export async function requireSetupAccess(
  req: Request,
): Promise<{ status: number; message: string } | null> {
  if ((await countUsers()) === 0) {
    // Before the first account exists, an optional BOOKKEEPRR_SETUP_TOKEN
    // (X-Bookkeeprr-Setup-Token header) keeps strangers out of the wizard.
    return setupTokenMatches(presentedSetupToken(req))
      ? null
      : { status: 403, message: SETUP_TOKEN_MESSAGE };
  }
  const ctx = await requireAdmin(req);
  return 'status' in ctx ? ctx : null;
}
