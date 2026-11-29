/**
 * Login must not reveal whether an account exists or is disabled to someone
 * who does not know its password: unknown users pay the same argon2 verify
 * cost, and "Account disabled" only appears after the correct password.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as PasswordModule from '@/server/auth/password';

vi.mock('@/server/auth/password', async (importOriginal) => {
  const orig = await importOriginal<typeof PasswordModule>();
  return { ...orig, verifyPassword: vi.fn(orig.verifyPassword) };
});

import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, insertOidcUser, updateUser } from '@/server/db/users';
import { hashPassword, verifyPassword, DUMMY_PASSWORD_HASH } from '@/server/auth/password';
import { POST as webLogin } from '@/app/api/auth/login/route';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
  vi.mocked(verifyPassword).mockClear();
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

const routes = [
  { name: 'web', path: '/api/auth/login', handler: webLogin },
  { name: 'mobile', path: '/api/mobile/auth/login', handler: mobileLogin },
] as const;

function req(path: string, username: string, password: string): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
}

for (const r of routes) {
  describe(`${r.name} login enumeration`, () => {
    it('runs a dummy argon2 verify for an unknown user', async () => {
      const res = await r.handler(req(r.path, 'nobody', PASSWORD));
      expect(res.status).toBe(401);
      expect(((await res.json()) as { message: string }).message).toBe(
        'Invalid username or password',
      );
      expect(verifyPassword).toHaveBeenCalledTimes(1);
      expect(vi.mocked(verifyPassword).mock.calls[0]![1]).toBe(DUMMY_PASSWORD_HASH);
    });

    it('runs a dummy verify for an account with no local password', async () => {
      await insertOidcUser({
        username: 'sso-only',
        role: 'user',
        oidcIssuer: 'https://idp.example.com/',
        oidcSubject: 'sub-1',
        email: null,
      });
      const res = await r.handler(req(r.path, 'sso-only', PASSWORD));
      expect(res.status).toBe(401);
      expect(verifyPassword).toHaveBeenCalledTimes(1);
    });

    it('a disabled account with the wrong password looks like any bad login', async () => {
      const u = await insertUser({
        username: 'off',
        passwordHash: await hashPassword(PASSWORD),
        role: 'user',
        mustChangePassword: false,
      });
      await updateUser(u.id, { disabled: true });
      const res = await r.handler(req(r.path, 'off', 'wrong-password'));
      expect(res.status).toBe(401);
      expect(((await res.json()) as { message: string }).message).toBe(
        'Invalid username or password',
      );
    });

    it('a disabled account with the right password is told it is disabled', async () => {
      const u = await insertUser({
        username: 'off2',
        passwordHash: await hashPassword(PASSWORD),
        role: 'user',
        mustChangePassword: false,
      });
      await updateUser(u.id, { disabled: true });
      const res = await r.handler(req(r.path, 'off2', PASSWORD));
      expect(res.status).toBe(401);
      expect(((await res.json()) as { message: string }).message).toBe('Account disabled');
    });
  });
}

describe('DUMMY_PASSWORD_HASH', () => {
  it('is a real argon2id hash with the production cost parameters', async () => {
    expect(DUMMY_PASSWORD_HASH).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
  });
});
