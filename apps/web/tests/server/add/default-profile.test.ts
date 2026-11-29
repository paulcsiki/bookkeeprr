import { describe, expect, it } from 'vitest';
import { pickDefaultProfile } from '@/components/add/default-profile';

describe('pickDefaultProfile', () => {
  it('prefers the profile marked default over the first one', () => {
    const profiles = [
      { id: 1, name: 'Any', isDefault: false },
      { id: 3, name: 'HQ', isDefault: true },
    ];
    expect(pickDefaultProfile(profiles)?.id).toBe(3);
  });

  it('falls back to the first profile, and null for none', () => {
    expect(pickDefaultProfile([{ id: 2, name: 'A' }])?.id).toBe(2);
    expect(pickDefaultProfile([])).toBeNull();
    expect(pickDefaultProfile(undefined)).toBeNull();
  });
});
