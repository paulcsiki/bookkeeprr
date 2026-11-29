/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OidcForm, type OidcFormConfig } from '@/app/(app)/settings/auth/OidcForm';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const CFG: OidcFormConfig = {
  enabled: true,
  issuer: 'https://auth.example.com/',
  clientId: 'bookkeeprr',
  clientSecret: '',
  scopes: ['a', 'b'],
  buttonLabel: 'Sign in with SSO',
  usernameClaim: 'preferred_username',
  emailClaim: 'email',
  groupsClaim: 'groups',
  allowedGroups: [],
  adminGroups: [],
  autoCreateUsers: false,
  localLoginDisabled: false,
};

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(
    async () => new Response(JSON.stringify({ config: {} }), { status: 200 }),
  );
});
afterEach(cleanup);

function savedScopes(): string[] {
  const init = apiFetch.mock.calls.at(-1)![1] as RequestInit;
  return (JSON.parse(String(init.body)) as OidcFormConfig).scopes;
}

describe('Sign-in > OpenID Connect scopes (token input)', () => {
  it('renders one chip per scope', () => {
    render(<OidcForm initial={CFG} />);
    expect(screen.getByText('a')).toBeTruthy();
    expect(screen.getByText('b')).toBeTruthy();
  });

  it('adds a scope on Enter, clears the input and saves it', async () => {
    render(<OidcForm initial={CFG} />);
    const input = screen.getByLabelText('Scopes') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'new-token' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('');
    expect(screen.getByText('new-token')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(savedScopes()).toEqual(['a', 'b', 'new-token']);
  });

  it('removes a scope with its remove button', async () => {
    render(<OidcForm initial={CFG} />);
    fireEvent.click(screen.getByLabelText('Remove a'));
    expect(screen.queryByText('a')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(savedScopes()).toEqual(['b']);
  });
});
