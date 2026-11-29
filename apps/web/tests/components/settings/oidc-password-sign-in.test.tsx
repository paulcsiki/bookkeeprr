/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { OidcForm, type OidcFormConfig } from '@/app/(app)/settings/auth/OidcForm';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const MASK = '••••••••';
const unconfigured: OidcFormConfig = {
  enabled: false,
  issuer: '',
  clientId: '',
  clientSecret: '',
  scopes: ['openid'],
  buttonLabel: 'Sign in with SSO',
  usernameClaim: 'preferred_username',
  emailClaim: 'email',
  groupsClaim: 'groups',
  allowedGroups: [],
  adminGroups: [],
  autoCreateUsers: false,
  localLoginDisabled: false,
};
const configured: OidcFormConfig = {
  ...unconfigured,
  enabled: true,
  issuer: 'https://auth.example.com/',
  clientId: 'bookkeeprr',
  clientSecret: MASK,
};

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue(
    new Response(JSON.stringify({ config: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
});
afterEach(cleanup);

const toggle = (): HTMLElement => screen.getByRole('switch', { name: /Password sign-in/ });

describe('Settings > Authentication: Password sign-in (SSO only)', () => {
  it('is disabled with the reason while single sign-on is not configured', () => {
    render(<OidcForm initial={unconfigured} />);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText('Set up single sign-on before turning password sign-in off.'),
    ).toBeTruthy();
  });

  it('turning it off warns about the break-glass variable and saves localLoginDisabled', async () => {
    render(<OidcForm initial={configured} />);
    expect((toggle() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('note').textContent).toMatch(/BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1/);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const [url, init] = apiFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/auth/oidc/config');
    expect(JSON.parse(String(init.body))).toMatchObject({ localLoginDisabled: true });
  });

  it('never sends SSO only when the save leaves OIDC unconfigured', async () => {
    render(<OidcForm initial={{ ...configured, localLoginDisabled: true }} />);
    fireEvent.click(screen.getByRole('switch', { name: /Enable single sign-on/ }));
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const init = apiFetch.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      enabled: false,
      localLoginDisabled: false,
    });
  });

  it('notes when the break-glass variable is keeping password sign-in on', () => {
    render(<OidcForm initial={{ ...configured, localLoginDisabled: true }} localLoginForcedOn />);
    expect(screen.getByText(/is set on this\s+server/)).toBeTruthy();
  });

  it('shows an error toast when a failed save has no JSON body', async () => {
    apiFetch.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    render(<OidcForm initial={configured} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(vi.mocked(toast.error).mock.calls.at(-1)![0]).toMatch(/502/);
  });
});
