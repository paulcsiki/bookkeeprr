/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { apiFetch } from '@/lib/api-fetch';
import { ProfileSection } from '@/app/(app)/account/components/ProfileSection';
import { AccountMeProvider, type AccountMe } from '@/app/(app)/account/account-me';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;

afterEach(cleanup);

const base: AccountMe = {
  id: 1,
  username: 'owner@example.com',
  email: 'old-gravatar@example.com',
  displayName: null,
  role: 'admin',
  avatarUrl: null,
  authSource: 'local',
  hasPassword: true,
  totpEnabledAt: null,
  soleAdmin: false,
  createdAt: Date.UTC(2024, 2, 1),
};

function renderWith(patch: Partial<AccountMe> = {}): void {
  render(
    <AccountMeProvider me={{ ...base, ...patch }}>
      <ProfileSection />
    </AccountMeProvider>,
  );
}

describe('ProfileSection', () => {
  it('explains the display name is what other members see, and who sees the email', () => {
    renderWith();
    expect(screen.getByText(/What other members see/)).toBeTruthy();
    expect(
      screen.getByText(
        /members see "Member 1" instead. Admins can see your email in Settings > Users./,
      ),
    ).toBeTruthy();
  });

  it('shows no save bar until a field changes; Discard reverts it', () => {
    renderWith();
    expect(screen.queryByRole('button', { name: /Save changes/i })).toBeNull();
    const name = document.querySelector('#profile-display-name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Owner' } });
    expect(
      (screen.getByRole('button', { name: /Save changes/i }) as HTMLButtonElement).disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Discard/i }));
    expect((document.querySelector('#profile-display-name') as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: /Save changes/i })).toBeNull();
  });

  it('local accounts see one read-only Email: the sign-in email', () => {
    renderWith();
    expect(screen.queryByText('Sign-in email')).toBeNull();
    expect(screen.getAllByText('Email')).toHaveLength(1);
    expect(document.querySelector('#profile-email')).toBeNull();
    expect(screen.getByTestId('profile-email').textContent).toBe('owner@example.com');
    expect(screen.getByText(/Ask an admin to change it/)).toBeTruthy();
    expect(screen.queryByText('old-gravatar@example.com')).toBeNull();
  });

  it('legacy local accounts see a read-only Sign-in name and an editable Email', () => {
    renderWith({ username: 'alice', email: 'alice@real.example' });
    expect(screen.getByText('Sign-in name')).toBeTruthy();
    expect(screen.getByTestId('profile-sign-in-name').textContent).toBe('alice');
    expect(screen.getByText(/Ask an admin to change it/)).toBeTruthy();
    expect(screen.getAllByText('Email')).toHaveLength(1);
    const email = document.querySelector('#profile-email') as HTMLInputElement;
    expect(email).toBeTruthy();
    expect(email.value).toBe('alice@real.example');
  });

  it('legacy local accounts save their edited email', async () => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ user: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    renderWith({ username: 'alice', email: null });
    fireEvent.change(document.querySelector('#profile-email')!, {
      target: { value: 'alice@new.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/auth/me/profile');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      displayName: '',
      email: 'alice@new.example',
    });
  });

  it('SSO accounts see the provider email, read-only', () => {
    renderWith({ authSource: 'oidc', hasPassword: false, username: 'sso-user@idp.example' });
    expect(screen.getByTestId('profile-email').textContent).toBe('old-gravatar@example.com');
    expect(screen.getByText(/Comes from your single sign-on account/)).toBeTruthy();
  });

  it('never prefixes the email handle with @', () => {
    renderWith();
    expect(document.body.textContent).not.toContain('@owner@example.com');
  });

  it('saving sends only the display name', async () => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ user: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    renderWith();
    fireEvent.change(document.querySelector('#profile-display-name')!, {
      target: { value: 'Owner' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/auth/me/profile');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ displayName: 'Owner' });
  });

  it('sole admin: Delete account is Not available with Manage users and no delete button', () => {
    renderWith({ soleAdmin: true });
    const card = screen.getByTestId('delete-account-card');
    expect(within(card).getByText('Not available')).toBeTruthy();
    expect(within(card).getByText(/only admin/i)).toBeTruthy();
    const manage = within(card).getByRole('link', { name: /Manage users/i });
    expect(manage.getAttribute('href')).toBe('/settings/users');
    expect(within(card).queryByRole('button', { name: /Delete my account/i })).toBeNull();
  });

  it('other local accounts can open the delete dialog', () => {
    renderWith({ role: 'user' });
    const card = screen.getByTestId('delete-account-card');
    expect(within(card).queryByText('Not available')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: /Delete my account/i }));
    expect(screen.getByRole('dialog', { name: /Delete your account/i })).toBeTruthy();
  });

  it('SSO accounts are told an admin removes them', () => {
    renderWith({ role: 'user', authSource: 'oidc', hasPassword: false });
    const card = screen.getByTestId('delete-account-card');
    expect(within(card).getByText(/an admin removes it/i)).toBeTruthy();
    expect(within(card).queryByRole('button')).toBeNull();
  });
});
