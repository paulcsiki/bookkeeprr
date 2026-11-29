/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { apiFetch } from '@/lib/api-fetch';
import { TotpSetupDialog } from '@/app/(app)/account/components/TotpSetupDialog';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;

afterEach(() => {
  cleanup();
  mockFetch.mockReset();
});

const SETUP = {
  secret: 'JBSWY3DPEHPK3PXP',
  otpauthUri: 'otpauth://totp/x',
  qrCodeDataUrl: 'data:image/png;base64,AA',
  recoveryCodes: Array.from({ length: 10 }, (_, i) => `aaaa-bbbb-000${i}`),
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function toVerifyStep(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
}

function fill(password: string, code = '123456'): void {
  fireEvent.change(document.querySelector('#totp-current-password')!, {
    target: { value: password },
  });
  fireEvent.change(document.querySelector('#totp-code')!, { target: { value: code } });
}

describe('TotpSetupDialog', () => {
  it('sends the current password with the code', async () => {
    mockFetch
      .mockResolvedValueOnce(json(200, SETUP))
      .mockResolvedValueOnce(json(200, { ok: true }));
    render(<TotpSetupDialog onClose={vi.fn()} onEnabled={vi.fn()} />);
    await toVerifyStep();
    fill('my-password');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await screen.findByText(/Save these recovery codes/);
    const [, init] = mockFetch.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      currentPassword: 'my-password',
      code: '123456',
      secret: SETUP.secret,
    });
  });

  it('asks for the password before calling the server', async () => {
    mockFetch.mockResolvedValueOnce(json(200, SETUP));
    render(<TotpSetupDialog onClose={vi.fn()} onEnabled={vi.fn()} />);
    await toVerifyStep();
    fill('');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('Enter your current password.')).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('shows a wrong password (403) and a lockout (429) inline, staying open', async () => {
    mockFetch
      .mockResolvedValueOnce(json(200, SETUP))
      .mockResolvedValueOnce(json(403, { message: 'Incorrect password.' }))
      .mockResolvedValueOnce(json(429, { message: 'Too many attempts. Try again in 30 seconds.' }));
    const onEnabled = vi.fn();
    render(<TotpSetupDialog onClose={vi.fn()} onEnabled={onEnabled} />);
    await toVerifyStep();
    fill('wrong');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('Incorrect password.')).toBeTruthy();
    expect((document.querySelector('#totp-current-password') as HTMLInputElement).value).toBe('');
    fill('wrong-again');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText(/Too many attempts/)).toBeTruthy();
    expect(onEnabled).not.toHaveBeenCalled();
  });

  it('409 (already on) shows the message and refreshes the account view', async () => {
    mockFetch
      .mockResolvedValueOnce(json(200, SETUP))
      .mockResolvedValueOnce(json(409, { message: 'Two-factor authentication is already on.' }));
    const onEnabled = vi.fn();
    render(<TotpSetupDialog onClose={vi.fn()} onEnabled={onEnabled} />);
    await toVerifyStep();
    fill('pw');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText(/already on/)).toBeTruthy();
    await waitFor(() => expect(onEnabled).toHaveBeenCalled());
  });

  it('shows the server message when setup itself is refused', async () => {
    mockFetch.mockResolvedValueOnce(json(409, { message: 'Already on. Turn it off first.' }));
    render(<TotpSetupDialog onClose={vi.fn()} onEnabled={vi.fn()} />);
    expect(await screen.findByText('Already on. Turn it off first.')).toBeTruthy();
  });

  it('Escape mid-setup closes without reporting two-factor as on', async () => {
    mockFetch.mockResolvedValueOnce(json(200, SETUP));
    const onClose = vi.fn();
    const onEnabled = vi.fn();
    render(<TotpSetupDialog onClose={onClose} onEnabled={onEnabled} />);
    await toVerifyStep();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onEnabled).not.toHaveBeenCalled();
  });

  it('reports two-factor as on as soon as it is verified, and guards the codes step', async () => {
    mockFetch
      .mockResolvedValueOnce(json(200, SETUP))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const onClose = vi.fn();
    const onEnabled = vi.fn();
    render(<TotpSetupDialog onClose={onClose} onEnabled={onEnabled} />);
    await toVerifyStep();
    fill('my-password');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await screen.findByText(/Save these recovery codes/);
    expect(onEnabled).toHaveBeenCalledTimes(1);
    // Neither Escape nor a corner X can dismiss the one-time recovery codes
    // before they are confirmed as saved.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    // Once ticked, the X comes back and closes without reporting twice.
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onEnabled).toHaveBeenCalledTimes(1);
  });

  it('a non-JSON setup error shows the fallback message', async () => {
    mockFetch.mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }));
    render(<TotpSetupDialog onClose={vi.fn()} onEnabled={vi.fn()} />);
    expect(await screen.findByText(/Could not initialize 2FA setup/)).toBeTruthy();
  });
});
