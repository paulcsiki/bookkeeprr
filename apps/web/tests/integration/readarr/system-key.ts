import { apiKeySetting } from '@/server/db/settings/api-key';

/**
 * Mutating Readarr routes accept the system X-Api-Key (or an admin). Flow
 * tests authenticate as the system actor, like a Readarr-compatible tool.
 */
export const READARR_TEST_KEY = 'readarr-test-key';
export const SYSTEM_HEADERS = { 'x-api-key': READARR_TEST_KEY };

export async function setReadarrSystemKey(): Promise<void> {
  await apiKeySetting.set({ key: READARR_TEST_KEY, createdAt: '2026-01-01T00:00:00Z' });
}
