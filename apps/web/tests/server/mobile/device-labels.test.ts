import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { getDb } from '@/server/db/client';
import { mobileTokens } from '@/server/db/schema';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { createExchangeCode } from '@/server/mobile/exchange-codes';
import { issueMobileToken } from '@/server/mobile/tokens';
import { POST as exchange } from '@/app/api/mobile/exchange/route';
import { POST as login } from '@/app/api/mobile/auth/login/route';
import { POST as refresh } from '@/app/api/mobile/auth/refresh/route';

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

async function makeUser(): Promise<number> {
  const u = await insertUser({
    username: 'ann@example.com',
    email: 'ann@example.com',
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: false,
  });
  return u.id;
}

function post(path: string, body: unknown, ua?: string): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(ua ? { 'user-agent': ua } : {}) },
    body: JSON.stringify(body),
  });
}

async function labelOf(token: string): Promise<string | null> {
  const hash = createHash('sha256').update(token).digest('hex');
  const rows = await getDb().select().from(mobileTokens).where(eq(mobileTokens.tokenHash, hash));
  return rows[0]?.label ?? null;
}

describe('mobile token labels', () => {
  it('exchange labels with device_name', async () => {
    const code = await createExchangeCode(await makeUser());
    const res = await exchange(
      post('/api/mobile/exchange', { exchange_code: code, device_name: 'Pixel 9' }),
    );
    const body = (await res.json()) as { token: string };
    expect(await labelOf(body.token)).toBe('Pixel 9');
  });

  it('exchange falls back to the User-Agent guess', async () => {
    const code = await createExchangeCode(await makeUser());
    const res = await exchange(
      post('/api/mobile/exchange', { exchange_code: code }, 'okhttp/4.12'),
    );
    const body = (await res.json()) as { token: string };
    expect(await labelOf(body.token)).toBe('Android phone');
  });

  it('login prefers device_name over the User-Agent', async () => {
    await makeUser();
    const res = await login(
      post(
        '/api/mobile/auth/login',
        { username: 'ann@example.com', password: PASSWORD, device_name: 'Pixel 9' },
        'okhttp/4.12',
      ),
    );
    const body = (await res.json()) as { token: string };
    expect(await labelOf(body.token)).toBe('Pixel 9');
  });

  it('login without device_name keeps the User-Agent label', async () => {
    await makeUser();
    const res = await login(
      post(
        '/api/mobile/auth/login',
        { username: 'ann@example.com', password: PASSWORD },
        'okhttp/4.12',
      ),
    );
    const body = (await res.json()) as { token: string };
    expect(await labelOf(body.token)).toBe('okhttp/4.12');
  });

  it('refresh backfills a null label but never overwrites one', async () => {
    const id = await makeUser();
    const bare = await issueMobileToken(id);
    const r1 = await refresh(
      post('/api/mobile/auth/refresh', { refreshToken: bare.refreshToken, device_name: 'Pixel 9' }),
    );
    const b1 = (await r1.json()) as { token: string; refreshToken: string };
    expect(await labelOf(b1.token)).toBe('Pixel 9');
    const r2 = await refresh(
      post('/api/mobile/auth/refresh', { refreshToken: b1.refreshToken, device_name: 'Other' }),
    );
    const b2 = (await r2.json()) as { token: string };
    expect(await labelOf(b2.token)).toBe('Pixel 9');
  });
});
