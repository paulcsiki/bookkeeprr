/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccountMenu } from '@/components/shell/AccountMenu';

const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch: apiFetchMock }));
vi.mock('@/components/shell/MobileAppDialog', () => ({ MobileAppDialog: () => null }));

afterEach(() => {
  cleanup();
  apiFetchMock.mockReset();
});

function me(user: Record<string, unknown>): void {
  apiFetchMock.mockResolvedValue(
    new Response(JSON.stringify({ user: { id: 1, role: 'user', ...user } }), { status: 200 }),
  );
}

async function openMenu(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
}

describe('AccountMenu', () => {
  it('shows your sign-in email plainly, with no "@" handle prefix', async () => {
    me({ username: 'ann@example.com', email: null, authSource: 'local' });
    render(<AccountMenu />);
    await openMenu();
    expect(screen.getByTestId('account-menu-email').textContent).toBe('ann@example.com');
  });

  it('shows the provider email for a single sign-on account', async () => {
    me({ username: 'ann', email: 'ann@idp.example', authSource: 'oidc' });
    render(<AccountMenu />);
    await openMenu();
    expect(screen.getByTestId('account-menu-email').textContent).toBe('ann@idp.example');
  });

  it('links your reading profile', async () => {
    me({ username: 'ann@example.com', email: null, authSource: 'local' });
    render(<AccountMenu />);
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Profile' }).getAttribute('href')).toBe('/profile');
  });

  it('has no per-user Notifications entry', async () => {
    me({ username: 'ann@example.com', email: null, authSource: 'local' });
    render(<AccountMenu />);
    await openMenu();
    expect(screen.queryByRole('menuitem', { name: /Notifications/ })).toBeNull();
  });

  it('stays hidden when /api/auth/me fails with a non-JSON body', async () => {
    apiFetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    const { container } = render(<AccountMenu />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe('');
  });
});
