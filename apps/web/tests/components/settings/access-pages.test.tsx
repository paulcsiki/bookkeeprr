/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UsersList, type UserView } from '@/app/(app)/settings/users/UsersList';
import { ApiKeyCard } from '@/app/(app)/settings/api/ApiKeyCard';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const base: Omit<UserView, 'id' | 'username' | 'role'> = {
  displayName: null,
  avatarUrl: null,
  mustChangePassword: false,
  disabled: false,
  authSource: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
};
const users: UserView[] = [
  { ...base, id: 1, username: 'paul', role: 'admin' },
  { ...base, id: 2, username: 'mira', role: 'admin', authSource: 'oidc' },
  { ...base, id: 3, username: 'tomo', role: 'user' },
];

function menuFor(name: string): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
  return screen.getByRole('menu', { name: `Actions for ${name}` });
}

beforeEach(() => {
  apiFetch.mockReset();
});
afterEach(cleanup);

describe('Users list', () => {
  it('shows a display name when one is set, the email otherwise', () => {
    const named = users.map((u) =>
      u.id === 3 ? { ...u, username: 'tomo@example.org', displayName: 'Tomo Sato' } : u,
    );
    render(<UsersList initial={named} currentUserId={1} />);
    const row = screen.getByTestId('user-row-tomo@example.org');
    expect(within(row).getByText('Tomo Sato')).toBeTruthy();
    expect(within(screen.getByTestId('user-row-paul')).getAllByText('paul').length).toBeGreaterThan(
      0,
    );
  });

  it('locks role, disable and delete for yourself', () => {
    render(<UsersList initial={users} currentUserId={1} />);
    const menu = menuFor('paul');
    for (const name of [/Make regular user/, /Disable/, /Delete user/]) {
      expect((within(menu).getByRole('menuitem', { name }) as HTMLButtonElement).disabled).toBe(
        true,
      );
    }
    expect(
      (within(menu).getByRole('menuitem', { name: 'Reset password' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it('locks the last active admin', () => {
    const solo = users.map((u) => (u.id === 2 ? { ...u, disabled: true } : u));
    render(<UsersList initial={solo} currentUserId={3} />);
    const menu = menuFor('paul');
    expect(within(menu).getByRole('menuitem', { name: /Disable/ }).textContent).toMatch(
      /Only admin left/,
    );
    expect(
      (within(menu).getByRole('menuitem', { name: /Disable/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('deletes only after confirming', async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return json({ ok: true });
      return json({ users: users.filter((u) => u.id !== 3) });
    });
    render(<UsersList initial={users} currentUserId={1} />);
    fireEvent.click(within(menuFor('tomo')).getByRole('menuitem', { name: /Delete user/ }));
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete user' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/api/users/3', { method: 'DELETE' }),
    );
  });

  it('toggles a role with PATCH', async () => {
    apiFetch.mockImplementation(async () => json({ users }));
    render(<UsersList initial={users} currentUserId={1} />);
    fireEvent.click(within(menuFor('tomo')).getByRole('menuitem', { name: 'Make admin' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const [url, init] = apiFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/users/3');
    expect(JSON.parse(String(init.body))).toEqual({ role: 'admin' });
  });

  it('unlocks sign-in for a password account (not for SSO accounts)', async () => {
    apiFetch.mockImplementation(async () => json({ ok: true, wasLocked: true }));
    render(<UsersList initial={users} currentUserId={1} />);
    expect(within(menuFor('mira')).queryByRole('menuitem', { name: 'Unlock sign-in' })).toBeNull();
    fireEvent.click(within(menuFor('tomo')).getByRole('menuitem', { name: 'Unlock sign-in' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/api/users/3/unlock-sign-in', { method: 'POST' }),
    );
    const { toast } = await import('sonner');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('tomo can sign in again'));
  });
});

describe('API key card', () => {
  const KEY = 'bkpr_secret_key_value_1234567890';

  it('keeps the key masked until revealed', async () => {
    apiFetch.mockImplementation(async () =>
      json({ enabled: true, key: KEY, createdAt: '2026-01-01T00:00:00.000Z' }),
    );
    render(<ApiKeyCard />);
    expect(await screen.findByText('Active')).toBeTruthy();
    expect(screen.queryByText(KEY)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal key' }));
    expect(screen.getByText(KEY)).toBeTruthy();
  });

  it('regenerates only after confirming', async () => {
    apiFetch.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'PATCH'
        ? json({ enabled: true, key: 'new-key', createdAt: null })
        : json({ enabled: true, key: KEY, createdAt: null }),
    );
    render(<ApiKeyCard />);
    fireEvent.click(await screen.findByRole('button', { name: /Regenerate/ }));
    expect(apiFetch.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate' }));
    await waitFor(() => {
      const patch = apiFetch.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH');
      expect(JSON.parse(String((patch![1] as RequestInit).body))).toEqual({ action: 'generate' });
    });
  });

  it('shows Off and a generate action without a key', async () => {
    apiFetch.mockImplementation(async () => json({ enabled: false, key: '', createdAt: null }));
    render(<ApiKeyCard />);
    expect(await screen.findByText('Off')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Generate key/ })).toBeTruthy();
  });
});
