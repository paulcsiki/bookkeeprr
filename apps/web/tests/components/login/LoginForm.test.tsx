/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LoginForm, type LoginOidc } from '@/app/login/LoginForm';
import { hardNavigate } from '@/lib/hard-navigate';

vi.mock('@/lib/hard-navigate', () => ({ hardNavigate: vi.fn() }));

const NO_SSO: LoginOidc = { enabled: false, buttonLabel: '', localDisabled: false };
const SSO: LoginOidc = {
  enabled: true,
  buttonLabel: 'Sign in with Authentik',
  localDisabled: false,
};
const SSO_ONLY: LoginOidc = { ...SSO, localDisabled: true };

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
let respond: (url: string, body: Record<string, unknown>) => Response;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  calls = [];
  respond = () => json({ user: { mustChangePassword: false } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, body });
      return respond(url, body);
    }),
  );
  vi.mocked(hardNavigate).mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillAndSubmit(user = 'alice', pw = 'secret-pw'): void {
  fireEvent.change(document.querySelector('#username')!, { target: { value: user } });
  fireEvent.change(document.querySelector('#password')!, { target: { value: pw } });
  fireEvent.click(screen.getByRole('button', { name: /^Sign in$/ }));
}

describe('LoginForm sign in', () => {
  it('signs in, sends remember, and navigates to next', async () => {
    render(<LoginForm next="/library" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/library'));
    expect(calls[0]!.url).toBe('/api/auth/login');
    expect(calls[0]!.body).toEqual({ username: 'alice', password: 'secret-pw', remember: true });
    expect(screen.getByText('Signing you in')).toBeTruthy();
  });

  it('sends remember false when Keep me signed in is off', async () => {
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fireEvent.click(screen.getByRole('switch', { name: /Keep me signed in/ }));
    fillAndSubmit();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body.remember).toBe(false);
  });

  it('shows the wrong-password alert and marks the fields', async () => {
    respond = () => json({ message: 'Invalid username or password' }, 401);
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Wrong email or password.',
    );
    expect(document.querySelector('#username')!.getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('#password')!.getAttribute('aria-invalid')).toBe('true');
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it('shows the server message on a 403 (SSO only flipped on mid-session)', async () => {
    respond = () =>
      json({ message: 'Password sign-in is turned off on this server. Use single sign-on.' }, 403);
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toMatch(/turned off on this server/);
  });

  it('embedded flow hides Keep me signed in, sends remember true + return_to, follows redirect_to', async () => {
    respond = () => json({ user: {}, redirect_to: 'bookkeeprr://auth?exchange=abc' });
    render(<LoginForm next="/" returnTo="bookkeeprr://auth" oidc={NO_SSO} />);
    expect(screen.queryByRole('switch')).toBeNull();
    fillAndSubmit();
    await waitFor(() =>
      expect(hardNavigate).toHaveBeenCalledWith('bookkeeprr://auth?exchange=abc'),
    );
    expect(calls[0]!.body).toMatchObject({ remember: true, return_to: 'bookkeeprr://auth' });
    expect(screen.getByText('Returning to the app...')).toBeTruthy();
  });

  it('shows the footer copy', () => {
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    expect(
      screen.getByText('New here or forgot your password? Ask the person who runs this server.'),
    ).toBeTruthy();
  });
});

describe('LoginForm two-factor', () => {
  beforeEach(() => {
    respond = (url) =>
      url === '/api/auth/login'
        ? json({ requiresTotp: true, challengeToken: 'chal' })
        : json({ user: { mustChangePassword: false } });
  });

  it('asks for a 6-digit code, keeps only digits, and re-sends remember', async () => {
    render(<LoginForm next="/library" returnTo={null} oidc={NO_SSO} />);
    fireEvent.click(screen.getByRole('switch', { name: /Keep me signed in/ }));
    fillAndSubmit();
    await screen.findByText('Two-factor check');
    const input = document.querySelector('#totp-code') as HTMLInputElement;
    const verify = screen.getByRole('button', { name: /^Verify$/ }) as HTMLButtonElement;
    expect(verify.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '12a34 567' } });
    expect(input.value).toBe('123456');
    fireEvent.click(verify);
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/library'));
    expect(calls[1]).toEqual({
      url: '/api/auth/login/totp',
      body: { challengeToken: 'chal', code: '123456', remember: false },
    });
  });

  it('a wrong code shows the alert', async () => {
    respond = (url) =>
      url === '/api/auth/login'
        ? json({ requiresTotp: true, challengeToken: 'chal' })
        : json({ message: 'Invalid code. Please try again.' }, 401);
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    await screen.findByText('Two-factor check');
    fireEvent.change(document.querySelector('#totp-code')!, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: /^Verify$/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/didn't match/);
  });

  it('a used-up challenge returns to the password step with a clear message', async () => {
    respond = (url) =>
      url === '/api/auth/login'
        ? json({ requiresTotp: true, challengeToken: 'chal' })
        : json({ message: 'Too many wrong codes. Please sign in again.' }, 401);
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    await screen.findByText('Two-factor check');
    fireEvent.change(document.querySelector('#totp-code')!, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: /^Verify$/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Too many wrong codes.*enter your password again/i,
    );
    expect(document.querySelector('#password')).not.toBeNull();
    expect(document.querySelector('#totp-code')).toBeNull();
  });

  it('formats a recovery code as XXXX-XXXX-XXXX and enables Verify only when complete', async () => {
    respond = (url) =>
      url === '/api/auth/login'
        ? json({ requiresTotp: true, challengeToken: 'chal' })
        : json({ message: 'Invalid code. Please try again.' }, 401);
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    await screen.findByText('Two-factor check');
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }));
    const input = (): HTMLInputElement => document.querySelector('#totp-code')!;
    const verify = (): HTMLButtonElement =>
      screen.getByRole('button', { name: /^Verify$/ }) as HTMLButtonElement;
    fireEvent.change(input(), { target: { value: 'abcdefghjkmn' } });
    expect(input().value).toBe('ABCD-EFGH-JKMN');
    expect(verify().disabled).toBe(false);
    fireEvent.change(input(), { target: { value: 'abcd efgh jkm' } });
    expect(input().value).toBe('ABCD-EFGH-JKM');
    expect(verify().disabled).toBe(true);
    fireEvent.change(input(), { target: { value: 'abcdefghjkmn' } });
    fireEvent.click(verify());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/That recovery code didn't work\./);
    expect(alert.textContent).not.toMatch(/30 seconds/);
  });

  it('switches to a recovery code and back to a different account', async () => {
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    await screen.findByText('Two-factor check');
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }));
    expect(screen.getByText('Recovery code')).toBeTruthy();
    fireEvent.change(document.querySelector('#totp-code')!, {
      target: { value: 'abcd-efgh-jkmn' },
    });
    expect((document.querySelector('#totp-code') as HTMLInputElement).value).toBe('ABCD-EFGH-JKMN');
    fireEvent.click(screen.getByRole('button', { name: /Different account/ }));
    expect(screen.getByText('Welcome back')).toBeTruthy();
  });
});

describe('LoginForm temporary password', () => {
  it('asks to choose a password inline, then follows redirect_to from change-password', async () => {
    respond = (url) =>
      url === '/api/auth/login'
        ? json({ user: { mustChangePassword: true } })
        : json({ ok: true, redirect_to: 'bookkeeprr://auth?exchange=xyz' });
    render(<LoginForm next="/" returnTo="bookkeeprr://auth" oidc={NO_SSO} />);
    fillAndSubmit();
    await screen.findByText('Choose your password');
    expect(hardNavigate).not.toHaveBeenCalled();
    const save = screen.getByRole('button', { name: /Save and continue/ }) as HTMLButtonElement;
    fireEvent.change(document.querySelector('#new-password')!, {
      target: { value: 'Brand-new-1' },
    });
    fireEvent.change(document.querySelector('#confirm-password')!, {
      target: { value: 'Brand-new' },
    });
    expect(screen.getByText("Doesn't match.")).toBeTruthy();
    expect(save.disabled).toBe(true);
    fireEvent.change(document.querySelector('#confirm-password')!, {
      target: { value: 'Brand-new-1' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(hardNavigate).toHaveBeenCalledWith('bookkeeprr://auth?exchange=xyz'),
    );
    expect(calls[1]).toEqual({
      url: '/api/auth/change-password',
      body: { newPassword: 'Brand-new-1', remember: true, return_to: 'bookkeeprr://auth' },
    });
  });

  it('web flow lands on next after choosing a password', async () => {
    respond = (url) =>
      url === '/api/auth/login' ? json({ user: { mustChangePassword: true } }) : json({ ok: true });
    render(<LoginForm next="/library" returnTo={null} oidc={NO_SSO} />);
    fillAndSubmit();
    await screen.findByText('Choose your password');
    fireEvent.change(document.querySelector('#new-password')!, {
      target: { value: 'Brand-new-1' },
    });
    fireEvent.change(document.querySelector('#confirm-password')!, {
      target: { value: 'Brand-new-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save and continue/ }));
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/library'));
  });
});

describe('LoginForm single sign-on', () => {
  it('has no SSO button when single sign-on is not configured', () => {
    render(<LoginForm next="/" returnTo={null} oidc={NO_SSO} />);
    expect(screen.queryByRole('button', { name: /SSO|Authentik/ })).toBeNull();
  });

  it('shows the SSO button with its label under an or divider', () => {
    render(<LoginForm next="/library" returnTo={null} oidc={SSO} />);
    const btn = screen.getByRole('button', { name: /Sign in with Authentik/ });
    expect(btn.closest('form')!.getAttribute('action')).toBe(
      '/api/auth/oidc/start?next=%2Flibrary',
    );
    expect(screen.getByText('or')).toBeTruthy();
    expect(document.querySelector('#password')).toBeTruthy();
  });

  it('SSO only shows just the SSO button and the explanation', () => {
    render(<LoginForm next="/" returnTo="bookkeeprr://auth" oidc={SSO_ONLY} />);
    expect(document.querySelector('#password')).toBeNull();
    expect(screen.queryByText('or')).toBeNull();
    expect(
      screen.getByText('Email and password sign-in is turned off on this server.'),
    ).toBeTruthy();
    const btn = screen.getByRole('button', { name: /Sign in with Authentik/ });
    expect(btn.closest('form')!.getAttribute('action')).toBe(
      '/api/auth/oidc/start?return_to=bookkeeprr%3A%2F%2Fauth',
    );
  });
});
