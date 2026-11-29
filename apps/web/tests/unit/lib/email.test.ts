import { describe, expect, it } from 'vitest';
import { EMAIL_MAX_LENGTH, emailProblem, isValidEmail } from '@/lib/email';

describe('isValidEmail', () => {
  it('accepts a normal address, trimmed', () => {
    expect(isValidEmail('  ann@example.com ')).toBe(true);
  });

  it('refuses non-addresses', () => {
    for (const bad of ['', 'ann', 'ann@', 'ann@example', 'a b@example.com', '@example.com']) {
      expect(isValidEmail(bad)).toBe(false);
    }
  });

  it('caps the length at 64 characters', () => {
    expect(EMAIL_MAX_LENGTH).toBe(64);
    const max = 'a'.repeat(EMAIL_MAX_LENGTH - 12) + '@example.com';
    expect(max).toHaveLength(EMAIL_MAX_LENGTH);
    expect(isValidEmail(max)).toBe(true);
    expect(isValidEmail('a' + max)).toBe(false);
    expect(emailProblem('a' + max)).toMatch(/at most 64 characters/);
    expect(emailProblem('ann')).toBe('Enter a valid email address.');
  });
});
