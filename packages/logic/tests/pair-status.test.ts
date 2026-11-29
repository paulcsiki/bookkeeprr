import { describe, it, expect } from 'vitest';
import {
  MAX_PAIR_AUTO_RENEWALS,
  PAIR_STATUS_POLL_MS,
  pairFailureCopy,
  pairStatusCopy,
} from '../src/pair-status';

describe('pair status copy', () => {
  it('names the subject in each failure reason', () => {
    expect(pairFailureCopy('account_disabled', 'the phone')).toBe(
      'This account is disabled, so the phone was not signed in. Ask an admin to enable it.',
    );
    expect(pairFailureCopy('must_change_password', 'the phone')).toMatch(/temporary password/);
    expect(pairFailureCopy('error', 'the other device')).toBe(
      'The server could not finish signing the other device in. Make a new code and try again.',
    );
    expect(pairFailureCopy(undefined, 'x')).toBe(pairFailureCopy('error', 'x'));
  });

  it('headlines carry the device name', () => {
    expect(pairStatusCopy.scanned('iPad')).toBe('Signing in iPad...');
    expect(pairStatusCopy.done('Pixel 8')).toBe('Signed in on Pixel 8');
  });

  it('polls every 2 s and caps renewals at 3', () => {
    expect(PAIR_STATUS_POLL_MS).toBe(2000);
    expect(MAX_PAIR_AUTO_RENEWALS).toBe(3);
  });
});
