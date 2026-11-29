import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'tok' }) }),
}));
const role = vi.hoisted(() => ({ current: 'user' as 'admin' | 'user' }));
vi.mock('@/server/db/sessions', () => ({
  getSessionByToken: async () => ({ userId: 7 }),
}));
vi.mock('@/server/db/users', () => ({
  getUser: async () => ({ id: 7, role: role.current, disabled: false }),
}));
vi.mock('@/app/(app)/library/import/ImportGridView', () => ({ ImportGridView: () => null }));

import LibraryImportPage from '@/app/(app)/library/import/page';

describe('/library/import admin gate', () => {
  beforeEach(() => {
    role.current = 'user';
  });

  it('sends members back to the library', async () => {
    await expect(LibraryImportPage()).rejects.toThrow('REDIRECT:/library');
  });

  it('renders for admins', async () => {
    role.current = 'admin';
    await expect(LibraryImportPage()).resolves.toBeTruthy();
  });
});
