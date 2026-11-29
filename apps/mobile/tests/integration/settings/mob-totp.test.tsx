/**
 * MobTotp screen integration tests.
 *
 * Tests the screen renders correctly in the not-enabled and enabled states.
 * Network calls are intercepted by the MSW server fixture.
 */
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { tokenStore } from '@/auth/token-store';
import MobTotp from '@/screens/settings/MobTotp';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ACCOUNT_KEY } from '@/api/hooks/useAccount';

// Mock navigation
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({ goBack: jest.fn() }),
    // Run the focus callback inside an effect (after commit), mirroring the
    // real useFocusEffect. Running it during render — as the old mock did —
    // triggers state updates mid-render and an infinite re-render loop under
    // the async render in @testing-library/react-native v14.
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
  };
});

// Mock the token store to be in an authenticated state
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 'test-token',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

// Silence the Clipboard deprecation warning — no external module installed
jest.mock('@react-native-clipboard/clipboard', () => ({ default: { setString: jest.fn() } }), {
  virtual: true,
});

let qc: QueryClient;
function renderScreen() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <MobTotp />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('MobTotp screen', () => {
  it('renders the screen container', async () => {
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('screen-mob-totp')).toBeTruthy());
  });

  it('shows back button', async () => {
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('back-button')).toBeTruthy());
  });
});

describe('MobTotp enabling 2FA', () => {
  const SETUP = {
    secret: 'JBSWY3DPEHPK3PXP',
    otpauthUri: 'otpauth://totp/x',
    qrCodeDataUrl: 'data:image/png;base64,AA',
    recoveryCodes: Array.from({ length: 10 }, (_, i) => `aaaa-bbbb-000${i}`),
  };
  let totpOn = false;
  let enableBodies: unknown[] = [];

  function useServer(enableReply: () => Response) {
    totpOn = false;
    enableBodies = [];
    server.use(
      http.get('https://srv/api/auth/me', () =>
        HttpResponse.json({
          user: {
            id: 1,
            username: 'admin',
            authSource: 'local',
            totpEnabledAt: totpOn ? Date.now() : null,
          },
        }),
      ),
      http.post('https://srv/api/auth/me/totp/setup', () => HttpResponse.json(SETUP)),
      http.post('https://srv/api/auth/me/totp/enable', async ({ request }) => {
        enableBodies.push(await request.json());
        return enableReply();
      }),
    );
  }

  async function toVerify(password: string) {
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-setup-totp'));
    await fireEvent.press(await screen.findByTestId('btn-totp-continue'));
    await fireEvent.changeText(await screen.findByTestId('input-enable-password'), password);
    await fireEvent.changeText(screen.getByTestId('input-totp-code'), '123456');
    await fireEvent.press(screen.getByTestId('btn-totp-verify'));
  }

  it('sends the current password with the code and shows the recovery codes', async () => {
    useServer(() => HttpResponse.json({ ok: true }));
    await toVerify('my-password');
    await waitFor(() => expect(screen.getByTestId('btn-totp-done')).toBeTruthy());
    expect(enableBodies[0]).toMatchObject({
      currentPassword: 'my-password',
      code: '123456',
      secret: SETUP.secret,
    });
  });

  it('a wrong password (403) shows inline and does not sign out', async () => {
    useServer(() => HttpResponse.json({ message: 'Incorrect password.' }, { status: 403 }));
    (tokenStore.clear as jest.Mock).mockClear();
    await toVerify('wrong');
    expect(await screen.findByText('Incorrect password.')).toBeTruthy();
    expect(screen.getByTestId('input-enable-password').props.value).toBe('');
    expect(tokenStore.clear).not.toHaveBeenCalled();
  });

  it('a lockout (429) shows the server message', async () => {
    useServer(() =>
      HttpResponse.json(
        { message: 'Too many attempts. Try again in 30 seconds.' },
        { status: 429, headers: { 'Retry-After': '30' } },
      ),
    );
    await toVerify('wrong');
    expect(await screen.findByText(/Too many attempts/)).toBeTruthy();
  });

  it('409 (already on) returns to the enabled view with the reason', async () => {
    useServer(() => {
      totpOn = true;
      return HttpResponse.json(
        { message: 'Two-factor authentication is already on.' },
        { status: 409 },
      );
    });
    await toVerify('pw');
    expect(await screen.findByTestId('btn-disable-totp')).toBeTruthy();
    expect(screen.getByText('Two-factor authentication is already on.')).toBeTruthy();
  });
});

describe('MobTotp recovery codes, turning off and regenerating', () => {
  const SETUP = {
    secret: 'JBSWY3DPEHPK3PXP',
    otpauthUri: 'otpauth://totp/x',
    qrCodeDataUrl: 'data:image/png;base64,AA',
    recoveryCodes: Array.from({ length: 10 }, (_, i) => `aaaa-bbbb-000${i}`),
  };

  function account(on: boolean) {
    server.use(
      http.get('https://srv/api/auth/me', () =>
        HttpResponse.json({
          user: {
            id: 1,
            username: 'admin',
            authSource: 'local',
            totpEnabledAt: on ? Date.now() : null,
          },
        }),
      ),
    );
  }

  it('shows a step bar and an "Add to authenticator app" action on the first step', async () => {
    account(false);
    server.use(http.post('https://srv/api/auth/me/totp/setup', () => HttpResponse.json(SETUP)));
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-setup-totp'));
    expect(await screen.findByTestId('totp-steps')).toBeTruthy();
    expect(screen.getByTestId('btn-totp-open-app')).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
  });

  it('Done stays disabled until the recovery codes are marked saved', async () => {
    account(false);
    server.use(
      http.post('https://srv/api/auth/me/totp/setup', () => HttpResponse.json(SETUP)),
      http.post('https://srv/api/auth/me/totp/enable', () => HttpResponse.json({ ok: true })),
    );
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-setup-totp'));
    await fireEvent.press(await screen.findByTestId('btn-totp-continue'));
    await fireEvent.changeText(await screen.findByTestId('input-enable-password'), 'pw');
    await fireEvent.changeText(screen.getByTestId('input-totp-code'), '123456');
    await fireEvent.press(screen.getByTestId('btn-totp-verify'));
    await waitFor(() => expect(screen.getByTestId('btn-totp-done')).toBeTruthy());
    expect(screen.getByText('aaaa-bbbb-0000')).toBeTruthy();
    expect(screen.getByTestId('btn-totp-done').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('totp-saved'));
    expect(screen.getByTestId('btn-totp-done').props.accessibilityState.disabled).toBe(false);
  });

  it('turning off asks for the password in a sheet and sends it', async () => {
    account(true);
    const bodies: unknown[] = [];
    server.use(
      http.delete('https://srv/api/auth/me/totp', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ok: true });
      }),
    );
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-disable-totp'));
    expect(screen.getByTestId('btn-disable-totp-confirm').props.accessibilityState.disabled).toBe(
      true,
    );
    await fireEvent.changeText(screen.getByTestId('input-disable-password'), 'my-pw');
    account(false);
    await fireEvent.press(screen.getByTestId('btn-disable-totp-confirm'));
    await waitFor(() => expect(bodies).toEqual([{ password: 'my-pw' }]));
    expect(await screen.findByTestId('btn-setup-totp')).toBeTruthy();
  });

  it('turning off refreshes the Account two-factor row right away', async () => {
    account(true);
    server.use(http.delete('https://srv/api/auth/me/totp', () => HttpResponse.json({ ok: true })));
    await renderScreen();
    qc.setQueryData(ACCOUNT_KEY, { stale: true });
    await fireEvent.press(await screen.findByTestId('btn-disable-totp'));
    await fireEvent.changeText(screen.getByTestId('input-disable-password'), 'my-pw');
    account(false);
    await fireEvent.press(screen.getByTestId('btn-disable-totp-confirm'));
    await waitFor(() => expect(qc.getQueryState(ACCOUNT_KEY)?.isInvalidated).toBe(true));
  });

  it('a dead session (401) when turning off signs out instead of "Incorrect password"', async () => {
    account(true);
    server.use(
      http.delete('https://srv/api/auth/me/totp', () =>
        HttpResponse.json({ error: 'unauthorized' }, { status: 401 }),
      ),
    );
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-disable-totp'));
    await fireEvent.changeText(screen.getByTestId('input-disable-password'), 'pw');
    await fireEvent.press(screen.getByTestId('btn-disable-totp-confirm'));
    await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
    expect(screen.queryByText('Incorrect password.')).toBeNull();
  });

  it('a wrong password when turning off shows the message and keeps 2FA on', async () => {
    account(true);
    server.use(
      http.delete('https://srv/api/auth/me/totp', () =>
        HttpResponse.json({ message: 'Incorrect password.' }, { status: 403 }),
      ),
    );
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-disable-totp'));
    await fireEvent.changeText(screen.getByTestId('input-disable-password'), 'nope');
    await fireEvent.press(screen.getByTestId('btn-disable-totp-confirm'));
    expect(await screen.findByText('Incorrect password.')).toBeTruthy();
  });

  it('regenerating shows ten new codes once', async () => {
    account(true);
    server.use(
      http.post('https://srv/api/auth/me/totp/recovery-codes/regenerate', () =>
        HttpResponse.json({
          recoveryCodes: Array.from({ length: 10 }, (_, i) => `new-code-000${i}`),
        }),
      ),
    );
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('btn-regen-totp'));
    await fireEvent.changeText(screen.getByTestId('input-regen-password'), 'pw');
    await fireEvent.press(screen.getByTestId('btn-regen-confirm'));
    expect(await screen.findByText('new-code-0000')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('totp-saved'));
    await fireEvent.press(screen.getByTestId('btn-regen-done'));
    expect(await screen.findByTestId('btn-regen-totp')).toBeTruthy();
  });

  it('single sign-on accounts are told it is managed elsewhere', async () => {
    server.use(
      http.get('https://srv/api/auth/me', () =>
        HttpResponse.json({
          user: { id: 1, username: 'sso', authSource: 'oidc', totpEnabledAt: null },
        }),
      ),
    );
    await renderScreen();
    expect(await screen.findByTestId('totp-external')).toBeTruthy();
    expect(screen.queryByTestId('btn-setup-totp')).toBeNull();
  });
});
