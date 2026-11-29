import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { generateApiKey } from '@/server/db/api-keys';
import { issueMobileToken } from '@/server/mobile/tokens';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { auditActor } from '@/server/audit/request';

let h: SeedHandle;
let userId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'carol',
    passwordHash: 'h',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
});
afterEach(() => h.cleanup());

function req(headers: Record<string, string>): Request {
  return new Request('http://localhost:3000/api/series', { method: 'POST', headers });
}

describe('auditActor', () => {
  it('resolves a session cookie to its user', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    expect(await auditActor(req({ cookie: `bookkeeprr_session=${s.token}` }))).toEqual({
      kind: 'user',
      userId,
      username: 'carol',
    });
  });

  it('resolves a mobile Bearer token to its user', async () => {
    const t = await issueMobileToken(userId);
    expect(await auditActor(req({ authorization: `Bearer ${t.token}` }))).toEqual({
      kind: 'user',
      userId,
      username: 'carol',
    });
  });

  it('resolves a personal API key to its user', async () => {
    const k = await generateApiKey(userId, 'script');
    expect(await auditActor(req({ authorization: `Bearer ${k.plaintext}` }))).toEqual({
      kind: 'user',
      userId,
      username: 'carol',
    });
  });

  it('records the instance X-Api-Key as system', async () => {
    await apiKeySetting.set({ key: 'instance-key', createdAt: '2026-11-24T00:00:00.000Z' });
    expect(await auditActor(req({ 'x-api-key': 'instance-key' }))).toEqual({ kind: 'system' });
  });

  it('is anonymous without credentials', async () => {
    expect(await auditActor(req({}))).toEqual({ kind: 'anonymous' });
  });
});
