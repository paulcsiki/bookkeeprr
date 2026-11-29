import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { withWriteLock } from '@/server/db/write-lock';
import { issueMobileToken, rotateRefreshToken } from '@/server/mobile/tokens';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { consumeExchangeCode } from '@/server/mobile/exchange-codes';
import { POST as refreshPOST } from '@/app/api/mobile/auth/refresh/route';
import { POST as exchangePOST } from '@/app/api/mobile/exchange/route';

/** Run `fn` while another task holds the global write lock; fail if `fn` waits for it. */
async function whileLockHeld<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let entered!: () => void;
  const inside = new Promise<void>((r) => (entered = r));
  const holder = withWriteLock(async () => {
    entered();
    await held;
  });
  await inside;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error('blocked on the write lock')), 1500),
      ),
    ]);
  } finally {
    release();
    await holder;
  }
}

function req(url: string, body: unknown, peer = '203.0.113.9'): Request {
  return new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bookkeeprr-peer': peer },
    body: JSON.stringify(body),
  });
}

describe('anonymous mobile routes and the write lock', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('an unknown refresh token is refused without waiting for the write lock', async () => {
    expect(await whileLockHeld(() => rotateRefreshToken('nope'))).toBeNull();
  });

  it('an unknown exchange code is refused without waiting for the write lock', async () => {
    expect(await whileLockHeld(() => consumeExchangeCode('nope'))).toBeNull();
    const res = await whileLockHeld(() =>
      exchangePOST(req('/api/mobile/exchange', { exchange_code: 'nope' })),
    );
    expect(res.status).toBe(401);
  });

  it('a shared address is not locked out by a modest flood of distinct bad tokens', async () => {
    for (let i = 0; i < 100; i++) {
      await refreshPOST(req('/api/mobile/auth/refresh', { refreshToken: `bad-${i}` }));
      await exchangePOST(req('/api/mobile/exchange', { exchange_code: `bad-${i}` }));
    }
    const res = await refreshPOST(req('/api/mobile/auth/refresh', { refreshToken: 'fresh-one' }));
    expect(res.status).toBe(401);
  });

  it('a flood of bad refresh tokens from one address is eventually 429 with Retry-After', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 320; i++) {
      last = await refreshPOST(req('/api/mobile/auth/refresh', { refreshToken: `bad-${i}` }));
      if (last.status === 429) break;
    }
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('a flood of bad exchange codes from one address is eventually 429', async () => {
    let last = 0;
    for (let i = 0; i < 320; i++) {
      last = (await exchangePOST(req('/api/mobile/exchange', { exchange_code: `bad-${i}` })))
        .status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });

  it('a valid refresh token still rotates while its address is over the miss budget', async () => {
    let last = 0;
    for (let i = 0; i < 320; i++) {
      last = (await refreshPOST(req('/api/mobile/auth/refresh', { refreshToken: `bad-${i}` })))
        .status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
    const user = await insertUser({
      username: 'limit-user',
      passwordHash: await hashPassword('hunter22'),
      role: 'user',
      mustChangePassword: false,
    });
    const issued = await issueMobileToken(user.id);
    const res = await refreshPOST(
      req('/api/mobile/auth/refresh', { refreshToken: issued.refreshToken }),
    );
    expect(res.status).toBe(200);
  });

  it('the same bad token repeated is cut off long before the address budget', async () => {
    let last = 0;
    for (let i = 0; i < 30; i++) {
      last = (await refreshPOST(req('/api/mobile/auth/refresh', { refreshToken: 'same' }))).status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });
});
