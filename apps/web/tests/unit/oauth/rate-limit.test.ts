import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRateLimiter,
  registerGlobalLimiter,
  registerPerIpLimiter,
  resetRateLimits,
  tokenLimiter,
} from '@/server/oauth/rate-limit';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  resetRateLimits();
});
afterEach(() => {
  resetRateLimits();
  vi.useRealTimers();
});

/** Uses up the per-IP register allowance for `ip`. */
function exhaustRegister(ip: string): void {
  for (let i = 0; i < 20; i++) expect(registerPerIpLimiter.check(ip)).toBe(true);
  expect(registerPerIpLimiter.check(ip)).toBe(false);
}

describe('createRateLimiter', () => {
  it('allows up to the limit within the window, then again after it slides', () => {
    const l = createRateLimiter({ windowMs: 1000, limit: 2 });
    expect(l.check('a')).toBe(true);
    expect(l.check('a')).toBe(true);
    expect(l.check('a')).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(l.check('a')).toBe(true);
  });

  it('rejects new keys when the map is full of live keys, but keeps serving known ones', () => {
    const l = createRateLimiter({ windowMs: 1000, limit: 5, maxKeys: 2 });
    expect(l.check('a')).toBe(true);
    expect(l.check('b')).toBe(true);
    expect(l.check('c')).toBe(false);
    expect(l.check('a')).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(l.check('c')).toBe(true);
  });
});

describe('oauth limiters are independent', () => {
  it('a token-limiter sweep does not wipe register counters', () => {
    exhaustRegister('1.2.3.4');
    for (let i = 0; i < 199; i++) registerGlobalLimiter.check('*');
    // Past the token window (1 min) but well inside the register window (1 h).
    vi.advanceTimersByTime(5 * 60 * 1000);
    for (let i = 0; i < 10_000; i++) tokenLimiter.check(`ip-${i}`);
    vi.advanceTimersByTime(2 * 60 * 1000);
    tokenLimiter.check('fresh-ip'); // map full: forces a sweep in the token limiter
    expect(registerPerIpLimiter.check('1.2.3.4')).toBe(false);
    // The global ceiling (200) still remembers its 199 hits: one slot left.
    expect(registerGlobalLimiter.check('*')).toBe(true);
    expect(registerGlobalLimiter.check('*')).toBe(false);
  });

  it('a full token-limiter map does not block new register keys', () => {
    for (let i = 0; i < 10_000; i++) expect(tokenLimiter.check(`ip-${i}`)).toBe(true);
    expect(tokenLimiter.check('one-more')).toBe(false);
    expect(registerPerIpLimiter.check('new-ip')).toBe(true);
    expect(registerGlobalLimiter.check('*')).toBe(true);
  });
});
