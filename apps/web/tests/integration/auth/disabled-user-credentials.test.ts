import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { generateApiKey, listApiKeysForUser } from '@/server/db/api-keys';
import { issueMobileToken } from '@/server/mobile/tokens';
import { authenticateRequest } from '@/server/auth/session-middleware';

let h: SeedHandle;
let userId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'dave@example.com',
    passwordHash: 'h',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
});
afterEach(() => h.cleanup());

const req = (headers: Record<string, string>) =>
  new NextRequest('http://localhost:3000/api/series', { headers });

describe('a disabled user', () => {
  it('is rejected for every credential kind while personal API keys are kept', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const t = await issueMobileToken(userId);
    const k = await generateApiKey(userId, 'script');
    const creds: Record<string, string>[] = [
      { cookie: `bookkeeprr_session=${s.token}` },
      { authorization: `Bearer ${t.token}` },
      { authorization: `Bearer ${k.plaintext}` },
    ];
    for (const c of creds) expect((await authenticateRequest(req(c))).kind).toBe('authenticated');

    await updateUser(userId, { disabled: true });
    for (const c of creds) expect((await authenticateRequest(req(c))).kind).toBe('unauthenticated');

    // Personal API keys are kept (listed on the user's own API keys page).
    expect(await listApiKeysForUser(userId)).toHaveLength(1);
  });
});
