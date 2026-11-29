/** @vitest-environment jsdom */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ForwardAuthForm } from '@/app/(app)/settings/auth/ForwardAuthForm';

// The form's unsaved-changes guard calls useRouter; stub navigation.
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
}));

const INITIAL = {
  enabled: false,
  trustedProxies: ['10.0.0.0/8'],
  userHeader: 'Remote-User',
  emailHeader: 'Remote-Email',
  groupsHeader: 'Remote-Groups',
  autoCreateUsers: true,
  allowedGroups: [],
  adminGroups: [],
};

describe('ForwardAuthForm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the trusted-proxies chips and header inputs', () => {
    render(<ForwardAuthForm initial={INITIAL} />);
    expect(screen.getByText('10.0.0.0/8')).toBeTruthy();
    expect(screen.getByLabelText(/Trusted proxies/i)).toBeTruthy();
    expect((screen.getByLabelText(/User header/i) as HTMLInputElement).value).toBe('Remote-User');
  });

  it('warns about an untrusted reverse proxy only when the server saw one', () => {
    const { unmount } = render(<ForwardAuthForm initial={INITIAL} />);
    expect(screen.queryByTestId('untrusted-proxy-warning')).toBeNull();
    unmount();
    render(
      <ForwardAuthForm
        initial={INITIAL}
        proxyWarning={{ peerIp: '172.17.0.1', detectedAt: '2026-11-21T00:00:00.000Z' }}
      />,
    );
    const note = screen.getByTestId('untrusted-proxy-warning');
    expect(note.textContent).toContain('172.17.0.1');
    expect(note.textContent).toMatch(/not trusted/i);
    // The fix is the client-IP-only env var, not the forward-auth list.
    expect(note.textContent).toContain('BOOKKEEPRR_TRUSTED_PROXIES=172.17.0.1');
    expect(note.textContent).toMatch(/only if this proxy also signs users in/i);
    expect(screen.queryByTestId('untrusted-proxy-forward-auth-risk')).toBeNull();
  });

  it('with forward-auth on, warns that trusting the proxy lets it sign in as anyone', () => {
    render(
      <ForwardAuthForm
        initial={{ ...INITIAL, enabled: true }}
        proxyWarning={{ peerIp: '172.17.0.1', detectedAt: '2026-11-21T00:00:00.000Z' }}
      />,
    );
    const risk = screen.getByTestId('untrusted-proxy-forward-auth-risk');
    expect(risk.textContent).toMatch(/sign in as any user/i);
    expect(risk.textContent).toMatch(/shared secret/i);
  });

  it('calls /api/auth/forward-auth/validate when "Validate connection" is clicked', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          ready: true,
          peerIp: '10.0.0.42',
          peerInTrustedProxies: true,
          userHeaderPresent: true,
          userHeaderValue: 'alice',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    render(<ForwardAuthForm initial={INITIAL} />);
    fireEvent.click(screen.getByText(/Validate connection/i));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalled();
    });
    const call = fetchSpy.mock.calls.find((c) =>
      String(c[0]).includes('/api/auth/forward-auth/validate'),
    );
    expect(call).toBeDefined();
  });

  it('shows the peer address with guidance that it must be the proxy', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          ready: false,
          peerIp: '192.168.1.20',
          clientIp: '192.168.1.20',
          peerInTrustedProxies: false,
          userHeaderName: 'Remote-User',
          userHeaderPresent: false,
          userHeaderValue: null,
          secretHeaderRequired: true,
          secretHeaderMatches: false,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    render(<ForwardAuthForm initial={INITIAL} />);
    fireEvent.click(screen.getByText(/Validate connection/i));
    await waitFor(() => expect(screen.getByText('Peer address')).toBeTruthy());
    expect(screen.getByText('192.168.1.20')).toBeTruthy();
    expect(screen.getByText(/must be the proxy's own address/i)).toBeTruthy();
    expect(screen.getByText('missing or wrong')).toBeTruthy();
  });

  it('sends a masked secret back as "" (keep the saved value)', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ config: INITIAL }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    render(
      <ForwardAuthForm
        initial={{ ...INITIAL, secretHeaderName: 'X-Proxy-Secret', secretValue: '••••••••' }}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Email header/i), { target: { value: 'X-Email' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.find((c) => String(c[0]).includes('/api/auth/forward-auth/config')),
      ).toBeDefined(),
    );
    const call = fetchSpy.mock.calls.find((c) =>
      String(c[0]).includes('/api/auth/forward-auth/config'),
    )!;
    const sent = JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
    expect(sent.secretValue).toBe('');
    expect(sent.secretHeaderName).toBe('X-Proxy-Secret');
  });

  it('only offers "Remove shared secret" when one is saved', () => {
    const { unmount } = render(<ForwardAuthForm initial={INITIAL} />);
    expect(screen.queryByRole('button', { name: /Remove shared secret/i })).toBeNull();
    unmount();
    render(
      <ForwardAuthForm
        initial={{ ...INITIAL, secretHeaderName: 'X-Proxy-Secret', secretValue: '••••••••' }}
      />,
    );
    expect(screen.getByRole('button', { name: /Remove shared secret/i })).toBeTruthy();
  });

  it('"Remove shared secret" saves an explicit clear (null value, empty header)', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ config: INITIAL }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    render(
      <ForwardAuthForm
        initial={{ ...INITIAL, secretHeaderName: 'X-Proxy-Secret', secretValue: '••••••••' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Remove shared secret/i }));
    expect(screen.getByText(/will be removed when you save/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.find((c) => String(c[0]).includes('/api/auth/forward-auth/config')),
      ).toBeDefined(),
    );
    const call = fetchSpy.mock.calls.find((c) =>
      String(c[0]).includes('/api/auth/forward-auth/config'),
    )!;
    const sent = JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
    expect(sent.secretValue).toBeNull();
    expect(sent.secretHeaderName).toBe('');
  });

  it('"Keep the secret" undoes a pending removal', () => {
    render(
      <ForwardAuthForm
        initial={{ ...INITIAL, secretHeaderName: 'X-Proxy-Secret', secretValue: '••••••••' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Remove shared secret/i }));
    fireEvent.click(screen.getByRole('button', { name: /Keep the secret/i }));
    expect((screen.getByLabelText(/Secret header/i) as HTMLInputElement).value).toBe(
      'X-Proxy-Secret',
    );
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
  });

  it('after saving a new secret, shows the masked value and offers Remove at once', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          config: { ...INITIAL, secretHeaderName: 'X-Proxy-Secret', secretValue: '••••••••' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    render(<ForwardAuthForm initial={INITIAL} />);
    expect(screen.queryByRole('button', { name: /Remove shared secret/i })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Secret header/i), {
      target: { value: 'X-Proxy-Secret' },
    });
    fireEvent.change(screen.getByLabelText(/Secret value/i), {
      target: { value: 'plain-text-secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Remove shared secret/i })).toBeTruthy(),
    );
    expect((screen.getByLabelText(/Secret value/i) as HTMLInputElement).value).toBe('••••••••');
    expect(document.body.innerHTML).not.toContain('plain-text-secret');
  });
});
