/**
 * The mobile "choose your password" changeToken is bound to the credential it
 * was issued for: an admin reset or a completed change invalidates it, and two
 * concurrent posts of the same token cannot both succeed.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { countMobileTokensForUser } from '@/server/mobile/tokens';
import { POST as login } from '@/app/api/mobile/auth/login/route';
import { POST as changePassword } from '@/app/api/mobile/auth/change-password/route';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

const PASSWORD = 'hunter22-correct';

function jsonReq(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function tempUser(username: string) {
  return insertUser({
    username,
    email: username,
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: true,
  });
}

async function changeTokenFor(username: string): Promise<string> {
  const res = await login(jsonReq('/api/mobile/auth/login', { username, password: PASSWORD }));
  return ((await res.json()) as { changeToken: string }).changeToken;
}

describe('mobile changeToken is bound to the credential', () => {
  it('is rejected after an admin reset issued a new temporary password', async () => {
    const u = await tempUser('rex@example.com');
    const changeToken = await changeTokenFor('rex@example.com');
    // Admin resets the password again (still a temporary one).
    await updateUser(u.id, {
      passwordHash: await hashPassword('admin-set-temp-2'),
      mustChangePassword: true,
    });
    const res = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'attacker-pw-1' }),
    );
    expect(res.status).toBe(401);
    const after = await getUser(u.id);
    expect(after?.mustChangePassword).toBe(true);
    expect(await verifyPassword('admin-set-temp-2', after!.passwordHash!)).toBe(true);
  });

  it('is rejected on a second use even if the flag were set again', async () => {
    const u = await tempUser('sue@example.com');
    const changeToken = await changeTokenFor('sue@example.com');
    const first = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(first.status).toBe(200);
    // Simulate the flag coming back (e.g. an admin toggling it) without a new hash.
    await updateUser(u.id, { mustChangePassword: true });
    const again = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'another-pw-1' }),
    );
    expect(again.status).toBe(401);
    expect(await verifyPassword('brand-new-pw', (await getUser(u.id))!.passwordHash!)).toBe(true);
  });

  it('concurrent double post: exactly one succeeds', async () => {
    const u = await tempUser('tom@example.com');
    const changeToken = await changeTokenFor('tom@example.com');
    const [a, b] = await Promise.all([
      changePassword(
        jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'first-pw-aaa' }),
      ),
      changePassword(
        jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'second-pw-bbb' }),
      ),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 401]);
    expect(await countMobileTokensForUser(u.id)).toBe(1);
    const winner = a.status === 200 ? 'first-pw-aaa' : 'second-pw-bbb';
    expect(await verifyPassword(winner, (await getUser(u.id))!.passwordHash!)).toBe(true);
  });
});
