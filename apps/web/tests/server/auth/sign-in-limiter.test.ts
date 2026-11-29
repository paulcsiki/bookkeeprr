/**
 * The in-process sign-in limiter: per-account and per-IP failure budgets with
 * exponential backoff, a per-challenge cap on TOTP guesses, env config.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkSignIn,
  formatRetryAfter,
  isChallengeExhausted,
  noteChallengeFailure,
  noteSignInFailure,
  noteSignInSuccess,
  reserveSignIn,
  resetSignInLimits,
  signInLimitConfig,
  limiterSizes,
  ipBucketKey,
  isSharedProxyRange,
} from '@/server/auth/sign-in-limiter';

const ENV_KEYS = [
  'BOOKKEEPRR_SIGNIN_RATE_LIMIT',
  'BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT',
  'BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP',
  'BOOKKEEPRR_SIGNIN_LOCKOUT_SECONDS',
  'BOOKKEEPRR_SIGNIN_MAX_LOCKOUT_SECONDS',
  'BOOKKEEPRR_SIGNIN_FAILURE_WINDOW_SECONDS',
  'BOOKKEEPRR_TOTP_MAX_ATTEMPTS',
  'BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_DEVICE',
  'BOOKKEEPRR_SIGNIN_LOCKOUT_MEMORY_SECONDS',
];

beforeEach(() => {
  resetSignInLimits();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  for (const k of ENV_KEYS) delete process.env[k];
});

const alice = { username: 'Alice', ip: '203.0.113.7' };

describe('defaults', () => {
  it('has sane defaults', () => {
    expect(signInLimitConfig()).toEqual({
      enabled: true,
      maxFailuresPerAccount: 5,
      maxFailuresPerIp: 20,
      maxFailuresPerDevice: 5,
      lockoutSeconds: 30,
      maxLockoutSeconds: 3600,
      failureWindowSeconds: 900,
      lockoutMemorySeconds: 86400,
      totpMaxAttempts: 5,
    });
  });

  it('reads overrides from env and ignores junk', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT = '3';
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = 'lots';
    process.env.BOOKKEEPRR_SIGNIN_RATE_LIMIT = 'off';
    const cfg = signInLimitConfig();
    expect(cfg.maxFailuresPerAccount).toBe(3);
    expect(cfg.maxFailuresPerIp).toBe(20);
    expect(cfg.enabled).toBe(false);
  });
});

describe('per-account budget', () => {
  it('locks the account after 5 failures, case-insensitively', () => {
    for (let i = 0; i < 4; i++) {
      noteSignInFailure(alice);
      expect(checkSignIn(alice)).toEqual({ ok: true });
    }
    noteSignInFailure({ username: 'ALICE', ip: '198.51.100.1' });
    // Every unknown client is refused for this account, whatever its IP...
    expect(checkSignIn({ username: 'alice', ip: alice.ip })).toEqual({
      ok: false,
      retryAfterSeconds: 30,
    });
    expect(checkSignIn({ username: 'alice', ip: '192.0.2.200' }).ok).toBe(false);
    // ...as is a caller with no IP at all.
    expect(checkSignIn({ username: 'alice', ip: null }).ok).toBe(false);
  });

  it('backs off exponentially, capped at the max', () => {
    for (let i = 0; i < 5; i++) noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: false, retryAfterSeconds: 30 });
    vi.advanceTimersByTime(30_000);
    expect(checkSignIn(alice)).toEqual({ ok: true });
    noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: false, retryAfterSeconds: 60 });
    vi.advanceTimersByTime(60_000);
    noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: false, retryAfterSeconds: 120 });
    for (let i = 0; i < 10; i++) noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: false, retryAfterSeconds: 3600 });
  });

  it('a successful sign-in resets the account counter', () => {
    for (let i = 0; i < 4; i++) noteSignInFailure(alice);
    noteSignInSuccess(alice);
    for (let i = 0; i < 4; i++) noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: true });
  });

  it('failures older than the window are forgotten', () => {
    for (let i = 0; i < 4; i++) noteSignInFailure(alice);
    vi.advanceTimersByTime(901_000);
    noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: true });
  });
  /** Guess whenever admitted, from a fresh IP each time, for `hours`; returns the count. */
  function patientGuesser(hours: number, waitExtraMs = 1000): number {
    const end = Date.now() + hours * 3600_000;
    let guesses = 0;
    while (Date.now() < end) {
      const r = reserveSignIn({ username: 'victim', ip: `198.51.100.${guesses % 250}` });
      if (r.ok) {
        r.ticket.fail();
        guesses++;
        vi.advanceTimersByTime(1000);
      } else {
        vi.advanceTimersByTime(r.retryAfterSeconds * 1000 + waitExtraMs);
      }
    }
    return guesses;
  }

  it('escalation reaches the max lockout and stays there for a patient guesser', () => {
    const guesses = patientGuesser(24);
    // 5 + the doubling steps + about one guess per max lockout (an hour).
    expect(guesses).toBeLessThan(40);
    noteSignInFailure({ username: 'victim', ip: '192.0.2.1' });
    expect(checkSignIn({ username: 'victim', ip: '192.0.2.1' })).toEqual({
      ok: false,
      retryAfterSeconds: 3600,
    });
  });

  it('waiting out a lockout plus the window buys no fresh budget', () => {
    for (let i = 0; i < 5; i++) noteSignInFailure(alice);
    // The 30 s lockout ends, then a full window passes quietly.
    vi.advanceTimersByTime(30_000 + 901_000);
    expect(checkSignIn(alice)).toEqual({ ok: true });
    noteSignInFailure(alice);
    // Still remembered: the next failure locks again, for longer.
    expect(checkSignIn(alice)).toEqual({ ok: false, retryAfterSeconds: 60 });
  });

  it('a lockout is remembered for a day after it ends, then forgotten', () => {
    for (let i = 0; i < 5; i++) noteSignInFailure(alice);
    vi.advanceTimersByTime(30_000 + 86_400_000 + 1000);
    for (let i = 0; i < 4; i++) noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: true });
  });

  it('a guesser who waits for every reset gets far fewer than the window allows', () => {
    // Waits out each lockout plus a whole window before trying again.
    expect(patientGuesser(24, 901_000)).toBeLessThan(40);
  });
});

describe('per-IP budget', () => {
  it('locks an IP spraying many usernames, not other IPs', () => {
    for (let i = 0; i < 20; i++) noteSignInFailure({ username: `user${i}`, ip: '203.0.113.9' });
    expect(checkSignIn({ ip: '203.0.113.9' }).ok).toBe(false);
    expect(checkSignIn({ ip: '203.0.113.10' })).toEqual({ ok: true });
  });

  it('success does not reset the IP counter', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    for (let i = 0; i < 2; i++) noteSignInFailure({ username: `u${i}`, ip: '203.0.113.9' });
    noteSignInSuccess({ username: 'mine', ip: '203.0.113.9' });
    noteSignInFailure({ username: 'u3', ip: '203.0.113.9' });
    expect(checkSignIn({ ip: '203.0.113.9' }).ok).toBe(false);
  });

  it('a missing IP is not a shared bucket', () => {
    for (let i = 0; i < 25; i++) noteSignInFailure({ username: `u${i}`, ip: null });
    expect(checkSignIn({ username: 'new', ip: null })).toEqual({ ok: true });
  });
});

describe('a full private IP behaves per account (shared proxy IP)', () => {
  it('a full public IP stays strict, even for an account within budget', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    for (let i = 0; i < 3; i++) noteSignInFailure({ username: `u${i}`, ip: '203.0.113.9' });
    expect(checkSignIn({ username: 'never-tried', ip: '203.0.113.9' }).ok).toBe(false);
  });

  it('recognises proxy-like ranges', () => {
    for (const ip of [
      '10.0.0.1',
      '172.17.0.1',
      '192.168.1.2',
      '127.0.0.1',
      '100.101.102.103',
      'fd00::1',
      '::1',
      '::ffff:10.0.0.1',
    ]) {
      expect(isSharedProxyRange(ip)).toBe(true);
    }
    for (const ip of ['203.0.113.9', '8.8.8.8', '2001:db8::1', null, 'junk']) {
      expect(isSharedProxyRange(ip)).toBe(false);
    }
  });

  it('still admits an account within its own budget', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    const proxy = '10.0.0.1';
    for (let i = 0; i < 3; i++) noteSignInFailure({ username: 'mallory-target', ip: proxy });
    expect(checkSignIn({ ip: proxy }).ok).toBe(false);
    // Another household member behind the same proxy can still sign in.
    expect(checkSignIn({ username: 'bob', ip: proxy })).toEqual({ ok: true });
  });

  it('does not reopen guessing: every account keeps its own budget', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    const proxy = '10.0.0.1';
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: 'bob', ip: proxy });
    expect(checkSignIn({ username: 'bob', ip: proxy }).ok).toBe(false);
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: 'carol', ip: proxy });
    expect(checkSignIn({ username: 'carol', ip: proxy }).ok).toBe(false);
  });

  it('20 failures from the proxy no longer lock out the returning user with a known device', () => {
    const proxy = '10.0.0.1';
    for (let i = 0; i < 20; i++) noteSignInFailure({ username: 'alice', ip: proxy });
    expect(checkSignIn({ username: 'alice', ip: proxy }).ok).toBe(false);
    expect(checkSignIn({ username: 'alice', ip: proxy, device: '1:phone' })).toEqual({ ok: true });
  });
});

describe('account lockout policy (strict, known devices excepted)', () => {
  it('a locked account refuses every unknown client, whatever its IP', () => {
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: 'alice', ip: '203.0.113.66' });
    for (const ip of ['203.0.113.66', '192.0.2.10', '2001:db8:9::1', null]) {
      expect(checkSignIn({ username: 'alice', ip }).ok).toBe(false);
    }
  });

  it('guesses spread over many IPs share one account-wide budget', () => {
    const admitted: boolean[] = [];
    for (let i = 0; i < 40; i++) {
      const keys = { username: 'alice', ip: `198.51.100.${i}` };
      const ok = checkSignIn(keys).ok;
      admitted.push(ok);
      if (ok) noteSignInFailure(keys);
    }
    expect(admitted.filter(Boolean).length).toBe(5);
  });

  it('a known device gets in while the account and its IP are locked', () => {
    for (let i = 0; i < 25; i++) noteSignInFailure({ username: 'alice', ip: '203.0.113.66' });
    expect(checkSignIn({ username: 'alice', ip: '203.0.113.66', device: '1:laptop' })).toEqual({
      ok: true,
    });
  });

  it('a known device has its own small budget, separate from other devices', () => {
    const laptop = { username: 'alice', ip: '203.0.113.7', device: '1:laptop' };
    for (let i = 0; i < 5; i++) noteSignInFailure(laptop);
    expect(checkSignIn(laptop)).toEqual({ ok: false, retryAfterSeconds: 30 });
    expect(checkSignIn({ ...laptop, device: '1:phone' })).toEqual({ ok: true });
  });

  it("a known device's failures count toward the account, not the IP", () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    for (let i = 0; i < 5; i++) {
      noteSignInFailure({ username: 'alice', ip: '203.0.113.7', device: '1:laptop' });
    }
    expect(checkSignIn({ ip: '203.0.113.7' })).toEqual({ ok: true });
    expect(checkSignIn({ username: 'alice', ip: '192.0.2.1' }).ok).toBe(false);
  });

  it("a known device's success does not reopen a locked account to guessers", () => {
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: 'alice', ip: '203.0.113.66' });
    noteSignInSuccess({ username: 'alice', ip: '192.0.2.10', device: '1:laptop' });
    expect(checkSignIn({ username: 'alice', ip: '203.0.113.66' }).ok).toBe(false);
    expect(checkSignIn({ username: 'alice', ip: '192.0.2.10', device: '1:laptop' }).ok).toBe(true);
  });

  it('the lockout ends: an unknown client may try again once it expires', () => {
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: 'alice', ip: null });
    expect(checkSignIn({ username: 'alice', ip: null }).ok).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(checkSignIn({ username: 'alice', ip: null })).toEqual({ ok: true });
  });
});

describe('in-flight reservations', () => {
  it('counts attempts still being checked against the budget', () => {
    const tickets = [];
    for (let i = 0; i < 5; i++) {
      const r = reserveSignIn({ username: 'alice', ip: `198.51.100.${i}` });
      expect(r.ok).toBe(true);
      if (r.ok) tickets.push(r.ticket);
    }
    const sixth = reserveSignIn({ username: 'alice', ip: '198.51.100.99' });
    expect(sixth.ok).toBe(false);
    for (const t of tickets) t.fail();
    // Now really locked: unknown clients are refused, a known device is not.
    expect(reserveSignIn({ username: 'alice', ip: '192.0.2.1' }).ok).toBe(false);
    const owner = reserveSignIn({ username: 'alice', ip: '192.0.2.1', device: '1:laptop' });
    expect(owner.ok).toBe(true);
  });

  it('a released ticket frees its slot without counting a failure', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT = '1';
    const a = reserveSignIn(alice);
    expect(a.ok && reserveSignIn(alice).ok).toBe(false);
    if (a.ok) a.ticket.release();
    expect(reserveSignIn(alice).ok).toBe(true);
  });

  it('settling twice is a no-op', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT = '2';
    const a = reserveSignIn(alice);
    if (!a.ok) throw new Error('expected ok');
    a.ticket.fail();
    a.ticket.fail();
    expect(checkSignIn(alice)).toEqual({ ok: true });
  });
});

describe('IPv6 bucketing', () => {
  it('shares one IP budget across a /56', () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    for (let i = 1; i <= 3; i++) {
      // Rotating through different /64s inside one /56.
      noteSignInFailure({ username: `u${i}`, ip: `2001:db8:1:2${i}::1` });
    }
    expect(checkSignIn({ ip: '2001:db8:1:ff::1' }).ok).toBe(false);
    expect(checkSignIn({ ip: '2001:db8:1:100::1' })).toEqual({ ok: true });
  });

  it('buckets by the /56 prefix', () => {
    expect(ipBucketKey('2001:db8:1:2ab::1')).toBe('2001:db8:1:200::/56');
    expect(ipBucketKey('2001:db8::1')).toBe('2001:db8:0:0::/56');
    expect(ipBucketKey('203.0.113.7')).toBe('203.0.113.7');
    expect(ipBucketKey(null)).toBeNull();
  });
});

describe('memory bounds', () => {
  it('a username spray never evicts an active lockout', () => {
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: 'victim', ip: null });
    expect(checkSignIn({ username: 'victim', ip: null }).ok).toBe(false);
    for (let i = 0; i < 10_001; i++) noteSignInFailure({ username: `spray${i}`, ip: null });
    expect(checkSignIn({ username: 'victim', ip: null }).ok).toBe(false);
    expect(limiterSizes().accounts).toBeLessThanOrEqual(10_001);
  });

  it('keys on at most 320 characters of a username', () => {
    const long = 'a'.repeat(5000);
    for (let i = 0; i < 5; i++) noteSignInFailure({ username: long, ip: null });
    expect(checkSignIn({ username: 'a'.repeat(320), ip: null }).ok).toBe(false);
  });
});

describe('disabled', () => {
  it('never blocks when BOOKKEEPRR_SIGNIN_RATE_LIMIT=off', () => {
    process.env.BOOKKEEPRR_SIGNIN_RATE_LIMIT = 'off';
    for (let i = 0; i < 50; i++) noteSignInFailure(alice);
    expect(checkSignIn(alice)).toEqual({ ok: true });
  });
});

describe('TOTP challenge cap', () => {
  it('kills a challenge after 5 wrong codes', () => {
    for (let i = 0; i < 4; i++) {
      noteChallengeFailure('tok-a');
      expect(isChallengeExhausted('tok-a')).toBe(false);
    }
    noteChallengeFailure('tok-a');
    expect(isChallengeExhausted('tok-a')).toBe(true);
    expect(isChallengeExhausted('tok-b')).toBe(false);
  });

  it('applies even when the account/IP limiter is off', () => {
    process.env.BOOKKEEPRR_SIGNIN_RATE_LIMIT = 'off';
    for (let i = 0; i < 5; i++) noteChallengeFailure('tok-c');
    expect(isChallengeExhausted('tok-c')).toBe(true);
  });
});

describe('formatRetryAfter', () => {
  it('reads naturally', () => {
    expect(formatRetryAfter(1)).toBe('1 second');
    expect(formatRetryAfter(30)).toBe('30 seconds');
    expect(formatRetryAfter(60)).toBe('1 minute');
    expect(formatRetryAfter(61)).toBe('2 minutes');
    expect(formatRetryAfter(900)).toBe('15 minutes');
  });
});
