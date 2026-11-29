/**
 * A TOTP challenge token is bound to the credential it was issued under: a
 * password change/reset or "sign out everywhere" between the password step
 * and the code step kills it, even with the right code.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { generateSecret, encryptSecret } from '@/server/auth/totp';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { POST as webLogin } from '@/app/api/auth/login/route';
import { POST as webLoginTotp } from '@/app/api/auth/login/totp/route';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';
import { POST as mobileLoginTotp } from '@/app/api/mobile/auth/login/totp/route';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});
afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

function req(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bookkeeprr-peer': '203.0.113.7' },
    body: JSON.stringify(body),
  });
}

const flows = [
  { name: 'web', login: webLogin, path: '/api/auth/login', totp: webLoginTotp },
  { name: 'mobile', login: mobileLogin, path: '/api/mobile/auth/login', totp: mobileLoginTotp },
] as const;

for (const f of flows) {
  describe(`${f.name} TOTP challenge binding`, () => {
    async function challenge(username: string) {
      const u = await insertUser({
        username,
        passwordHash: await hashPassword(PASSWORD),
        role: 'user',
        mustChangePassword: false,
      });
      const secret = generateSecret();
      await updateUser(u.id, {
        totpSecretEncrypted: encryptSecret(secret),
        totpEnabledAt: new Date(),
      });
      const res = await f.login(req(f.path, { username, password: PASSWORD }));
      const { challengeToken } = (await res.json()) as { challengeToken: string };
      const code = new TOTP({
        secret: Secret.fromBase32(secret),
        digits: 6,
        period: 30,
      }).generate();
      return { id: u.id, challengeToken, code };
    }

    it('the right code still works on an untouched account', async () => {
      const { challengeToken, code } = await challenge(`ok-${f.name}`);
      const res = await f.totp(req(`${f.path}/totp`, { challengeToken, code }));
      expect(res.status).toBe(200);
    });

    it('a password reset in between kills the challenge', async () => {
      const { id, challengeToken, code } = await challenge(`reset-${f.name}`);
      await updateUser(id, { passwordHash: await hashPassword('another-password-1') });
      const res = await f.totp(req(`${f.path}/totp`, { challengeToken, code }));
      expect(res.status).toBe(401);
      expect(((await res.json()) as { message: string }).message).toMatch(/sign in again/i);
    });

    it('sign out everywhere in between kills the challenge', async () => {
      const { id, challengeToken, code } = await challenge(`soe-${f.name}`);
      await signOutEverywhere(id, {}, { rotateCalendarFeed: true });
      const res = await f.totp(req(`${f.path}/totp`, { challengeToken, code }));
      expect(res.status).toBe(401);
    });
  });
}
