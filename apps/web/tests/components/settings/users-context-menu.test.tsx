/** @vitest-environment jsdom */
// Right-clicking a user row opens the same actions as its ellipsis button,
// with the same disabled states and hints, and runs the same handlers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UsersList, type UserView } from '@/app/(app)/settings/users/UsersList';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

type Item = { text: string; disabled: boolean };

function items(menu: HTMLElement): Item[] {
  return within(menu)
    .getAllByRole('menuitem')
    .map((el) => ({
      text: el.textContent ?? '',
      disabled:
        (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true',
    }));
}

function buttonItems(name: string): Item[] {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
  const out = items(screen.getByRole('menu', { name: `Actions for ${name}` }));
  fireEvent.keyDown(document, { key: 'Escape' });
  return out;
}

async function contextItems(username: string, name = username): Promise<Item[]> {
  fireEvent.contextMenu(screen.getByTestId(`user-row-${username}`));
  const menu = await screen.findByRole('menu', { name: `Actions for ${name}` });
  return items(menu);
}

beforeEach(() => apiFetch.mockReset());
afterEach(cleanup);

describe('Users list context menu', () => {
  it('mirrors the button menu for yourself (locked items + hints)', async () => {
    render(<UsersList initial={users} currentUserId={1} />);
    const fromButton = buttonItems('paul');
    expect(fromButton.filter((i) => i.disabled).map((i) => i.text)).toEqual([
      "Make regular userThat's you",
      "DisableThat's you",
      "Delete userThat's you",
    ]);
    expect(await contextItems('paul')).toEqual(fromButton);
  });

  it('mirrors the button menu for an SSO account (no password items)', async () => {
    render(<UsersList initial={users} currentUserId={1} />);
    const fromButton = buttonItems('mira');
    expect(fromButton.map((i) => i.text)).toEqual(['Make regular user', 'Disable', 'Delete user']);
    expect(await contextItems('mira')).toEqual(fromButton);
  });

  it('selecting an item runs the same handler', async () => {
    apiFetch.mockResolvedValue(
      new Response(JSON.stringify({ users }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    render(<UsersList initial={users} currentUserId={1} />);
    fireEvent.contextMenu(screen.getByTestId('user-row-tomo'));
    const menu = await screen.findByRole('menu', { name: 'Actions for tomo' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Make admin' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/users/3', expect.anything()));
    const init = apiFetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ role: 'admin' });

    fireEvent.contextMenu(screen.getByTestId('user-row-tomo'));
    fireEvent.click(
      within(await screen.findByRole('menu', { name: 'Actions for tomo' })).getByRole('menuitem', {
        name: 'Delete user',
      }),
    );
    expect(await screen.findByText(/Delete user "tomo"\?/)).toBeTruthy();
  });

  it('disabled items do nothing from the context menu', async () => {
    render(<UsersList initial={users} currentUserId={1} />);
    fireEvent.contextMenu(screen.getByTestId('user-row-paul'));
    const menu = await screen.findByRole('menu', { name: 'Actions for paul' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete user/ }));
    expect(screen.queryByText(/Delete user "paul"\?/)).toBeNull();
  });
});
