import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { generateApiKey } from '@/server/db/api-keys';
import { requireAdmin } from '@/server/auth/require-admin';
import type { AuthCredential, AuthResult } from '@/server/auth/session-middleware';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function admin() {
  return insertUser({
    username: 'root',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
}

describe('requireAdmin', () => {
  it('always hands back how the caller authenticated (refusal checks cannot fail open)', async () => {
    const a = await admin();
    const key = await generateApiKey(a.id, 'k');
    const s = await createSession({ userId: a.id, userAgent: null, ipAddress: null });
    const seen: (AuthCredential | undefined)[] = [];
    const variants: Record<string, string>[] = [
      { authorization: `Bearer ${key.plaintext}` },
      { cookie: `bookkeeprr_session=${s.token}` },
    ];
    for (const headers of variants) {
      const ctx = await requireAdmin(new Request('http://t/api/x', { headers }));
      if ('status' in ctx) throw new Error(`unexpected ${ctx.status}`);
      // Type-level: `auth` is required, not optional.
      const auth: Extract<AuthResult, { kind: 'authenticated' }> = ctx.auth;
      // Type-level: `credential` is required too, so isDelegatedCredential
      // can never see an unset credential and fail open.
      const credential: AuthCredential = auth.credential;
      seen.push(credential);
    }
    expect(seen).toEqual(['api-key', 'session']);
  });
});
