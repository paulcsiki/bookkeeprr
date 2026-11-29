import { describe, expect, it } from 'vitest';
import { selfAvatarEmail } from '@/lib/self-avatar';
import { avatarEmailFor } from '@/lib/avatar-email';

describe('selfAvatarEmail', () => {
  it('uses the sign-in email for local accounts, not a separate email', () => {
    expect(
      selfAvatarEmail({
        username: 'me@example.com',
        email: 'old@example.com',
        authSource: 'local',
      }),
    ).toBe('me@example.com');
  });

  it('uses the provider email for SSO accounts', () => {
    expect(
      selfAvatarEmail({ username: 'sub-123', email: 'me@idp.example', authSource: 'oidc' }),
    ).toBe('me@idp.example');
  });

  it('falls back to a placeholder when there is no email at all', () => {
    expect(selfAvatarEmail({ username: 'legacy', email: null, authSource: 'local' })).toBe(
      'legacy@local',
    );
  });
});

describe('avatarEmailFor (shared with the profile page)', () => {
  it('local accounts with an email sign-in name use it, not a diverged users.email', () => {
    expect(
      avatarEmailFor({ username: 'me@example.com', email: 'old@example.com', authSource: 'local' }),
    ).toBe('me@example.com');
  });

  it('legacy local accounts use users.email', () => {
    expect(
      avatarEmailFor({ username: 'alice', email: 'alice@real.example', authSource: 'local' }),
    ).toBe('alice@real.example');
  });

  it('is null when there is no email at all', () => {
    expect(avatarEmailFor({ username: 'alice', email: null, authSource: 'local' })).toBeNull();
    expect(avatarEmailFor({ username: 'alice', email: '  ', authSource: 'local' })).toBeNull();
  });

  it('SSO accounts use the provider email even when the subject looks like one', () => {
    expect(
      avatarEmailFor({ username: 'a@idp.example', email: 'b@idp.example', authSource: 'oidc' }),
    ).toBe('b@idp.example');
  });
});
