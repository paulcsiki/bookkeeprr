import type * as NodeCrypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { apiKeyMatches, validateApiKey, readarrError } from '@/server/readarr/auth';

const crypto = vi.hoisted(() => ({ calls: 0 }));
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeCrypto>();
  return {
    ...actual,
    timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
      crypto.calls++;
      return actual.timingSafeEqual(a, b);
    },
  };
});

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

describe('validateApiKey', () => {
  it("returns 'ok-no-key-set' when no key is configured (auth disabled)", async () => {
    const req = new Request('http://x/api/series');
    expect(await validateApiKey(req)).toBe('ok-no-key-set');
  });

  it("returns 'ok-key-set' when key matches X-Api-Key header", async () => {
    await apiKeySetting.set({ key: 'secret-key', createdAt: '2026-05-24T00:00:00Z' });
    const req = new Request('http://x/api/series', { headers: { 'x-api-key': 'secret-key' } });
    expect(await validateApiKey(req)).toBe('ok-key-set');
  });

  it("returns 'unauthorized' when header is missing", async () => {
    await apiKeySetting.set({ key: 'secret-key', createdAt: '2026-05-24T00:00:00Z' });
    const req = new Request('http://x/api/series');
    expect(await validateApiKey(req)).toBe('unauthorized');
  });

  it("returns 'unauthorized' when header is wrong", async () => {
    await apiKeySetting.set({ key: 'secret-key', createdAt: '2026-05-24T00:00:00Z' });
    const req = new Request('http://x/api/series', { headers: { 'x-api-key': 'wrong' } });
    expect(await validateApiKey(req)).toBe('unauthorized');
  });
});

describe('apiKeyMatches', () => {
  it('matches only the exact key, in constant time (timingSafeEqual)', () => {
    crypto.calls = 0;
    expect(apiKeyMatches('secret-key', 'secret-key')).toBe(true);
    expect(apiKeyMatches('secret-kez', 'secret-key')).toBe(false);
    // Different lengths still go through the constant-time compare.
    expect(apiKeyMatches('secret-key ', 'secret-key')).toBe(false);
    expect(apiKeyMatches('s', 'secret-key')).toBe(false);
    expect(crypto.calls).toBe(4);
  });

  it('never matches a missing or empty header, or an empty stored key', () => {
    expect(apiKeyMatches(null, 'secret-key')).toBe(false);
    expect(apiKeyMatches('', 'secret-key')).toBe(false);
    expect(apiKeyMatches('', '')).toBe(false);
  });
});

describe('readarrError', () => {
  it('returns Readarr-shaped error body', async () => {
    const res = readarrError(400, 'Bad', 'detail string');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ message: 'Bad', description: 'detail string' });
  });

  it('omits description when not provided', async () => {
    const res = readarrError(401, 'Unauthorized');
    const body = await res.json();
    expect(body).toEqual({ message: 'Unauthorized' });
  });
});
