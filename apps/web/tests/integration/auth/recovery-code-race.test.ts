/**
 * A recovery code is single-use even when several sign-ins race with it:
 * each request reads the user first (made slow here so the reads overlap),
 * and only one may spend the code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import {
  generateSecret,
  generateRecoveryCodes,
  encryptSecret,
  hashRecoveryCode,
} from '@/server/auth/totp';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import type * as UsersModule from '@/server/db/users';
import { POST as loginTotp } from '@/app/api/auth/login/totp/route';
import { POST as mobileLoginTotp } from '@/app/api/mobile/auth/login/totp/route';

// Widen the window between a route reading the user and acting on it.
vi.mock('@/server/db/users', async (importOriginal) => {
  const real = await importOriginal<typeof UsersModule>();
  return {
    ...real,
    getUser: async (id: number) => {
      const u = await real.getUser(id);
      await new Promise((r) => setTimeout(r, 25));
      return u;
    },
  };
});

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

function jsonReq(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('recovery code double-spend', () => {
  for (const [name, handler, path] of [
    ['web', loginTotp, '/api/auth/login/totp'],
    ['mobile', mobileLoginTotp, '/api/mobile/auth/login/totp'],
  ] as const) {
    it(`${name}: parallel uses of one recovery code sign in once`, async () => {
      const user = await insertUser({
        username: `race-${name}`,
        passwordHash: await hashPassword('hunter22-correct'),
        role: 'user',
        mustChangePassword: false,
      });
      const codes = generateRecoveryCodes();
      await updateUser(user.id, {
        totpSecretEncrypted: encryptSecret(generateSecret()),
        totpEnabledAt: new Date(),
        totpRecoveryCodesHashed: JSON.stringify(codes.map(hashRecoveryCode)),
      });
      const code = codes[0]!;
      const challenges = await Promise.all(
        [1, 2, 3, 4].map(async () => signChallengeToken((await getUser(user.id))!)),
      );
      const results = await Promise.all(
        challenges.map((challengeToken) =>
          handler(jsonReq(`http://localhost${path}`, { challengeToken, code })),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 401, 401, 401]);
      const remaining = JSON.parse((await getUser(user.id))!.totpRecoveryCodesHashed!) as string[];
      expect(remaining).toHaveLength(9);
      expect(remaining).not.toContain(hashRecoveryCode(code));
    });
  }
});
