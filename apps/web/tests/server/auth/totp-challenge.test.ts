import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  challengeMatchesUser,
  signChallengeToken,
  verifyChallengeToken,
} from '@/server/auth/totp-challenge';

const subject = (id: number, passwordHash = 'hash-a', credentialEpoch = 0) => ({
  id,
  passwordHash,
  credentialEpoch,
});

const TEST_SECRET = 'test-session-secret-at-least-32-chars-long';

describe('signChallengeToken / verifyChallengeToken', () => {
  beforeEach(() => {
    process.env.BOOKKEEPRR_SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    delete process.env.BOOKKEEPRR_SESSION_SECRET;
  });

  it('round-trips: verify returns the userId that was signed', async () => {
    const token = await signChallengeToken(subject(42));
    const result = await verifyChallengeToken(token);
    expect(result).not.toBeNull();
    expect(result?.userId).toBe(42);
  });

  it('returns null for a tampered token', async () => {
    const token = await signChallengeToken(subject(1));
    const [h, _p, sig] = token.split('.');
    // Corrupt the payload
    const tampered = `${h}.corrupted.${sig}`;
    expect(await verifyChallengeToken(tampered)).toBeNull();
  });

  it('returns null for a garbage string', async () => {
    expect(await verifyChallengeToken('not.a.jwt')).toBeNull();
  });

  it('tokens for different userIds are different', async () => {
    const a = await signChallengeToken(subject(1));
    const b = await signChallengeToken(subject(2));
    expect(a).not.toBe(b);
  });

  it('is bound to the password hash and credential epoch it was issued under', async () => {
    const claim = await verifyChallengeToken(await signChallengeToken(subject(7, 'hash-a', 2)));
    expect(claim).not.toBeNull();
    expect(await challengeMatchesUser(claim!, subject(7, 'hash-a', 2))).toBe(true);
    expect(await challengeMatchesUser(claim!, subject(7, 'hash-b', 2))).toBe(false);
    expect(await challengeMatchesUser(claim!, subject(7, 'hash-a', 3))).toBe(false);
    expect(await challengeMatchesUser(claim!, subject(8, 'hash-a', 2))).toBe(false);
    expect(
      await challengeMatchesUser(claim!, { id: 7, passwordHash: null, credentialEpoch: 2 }),
    ).toBe(false);
  });
});
