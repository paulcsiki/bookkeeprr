import { describe, expect, it } from 'vitest';
import { avatarUrlFor } from '@/lib/avatar-url';

describe('avatarUrlFor', () => {
  it('is null without an avatar', () => {
    expect(avatarUrlFor({ id: 3, avatarPath: null, avatarUpdatedAt: new Date(5) })).toBeNull();
  });

  it('carries the avatar stamp as a version', () => {
    expect(
      avatarUrlFor({ id: 3, avatarPath: 'avatars/3.png', avatarUpdatedAt: new Date(1234) }),
    ).toBe('/api/auth/me/avatar/3?v=1234');
  });

  it('changes when the avatar is replaced', () => {
    const a = avatarUrlFor({ id: 3, avatarPath: 'avatars/3.png', avatarUpdatedAt: new Date(1) });
    const b = avatarUrlFor({ id: 3, avatarPath: 'avatars/3.png', avatarUpdatedAt: new Date(2) });
    expect(a).not.toBe(b);
  });

  it('does not depend on the account row, so a sign-in neither busts it nor leaks it', () => {
    const row = { id: 3, avatarPath: 'avatars/3.png', avatarUpdatedAt: new Date(1234) };
    const a = avatarUrlFor({ ...row, updatedAt: new Date(10) } as typeof row);
    const b = avatarUrlFor({ ...row, updatedAt: new Date(99999) } as typeof row);
    expect(a).toBe(b);
  });

  it('has a fixed version for avatars stored before the stamp existed', () => {
    expect(avatarUrlFor({ id: 3, avatarPath: 'avatars/3.png', avatarUpdatedAt: null })).toBe(
      '/api/auth/me/avatar/3?v=0',
    );
  });
});
