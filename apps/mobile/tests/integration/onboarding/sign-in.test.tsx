import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import SignIn, { formatRecoveryCode } from '@/screens/onboarding/SignIn';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { useOnboarding } from '@/state/onboardingStore';
import { HandshakeResponse } from '@/api/schemas';
import { handshakeReply } from '../../mocks/onboarding-fixtures';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import type { AuthState } from '@/auth/AuthContext';

// Every request goes through the shared MSW handlers
// (tests/mocks/onboarding-fixtures.ts): password `wrong` fails, an email with
// `totp` gets two-factor (000000 fails), one with `temp` must choose a password.

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockSetOptions = jest.fn();
type RemoveEvent = { data: { action: { type: string } }; preventDefault: () => void };
const mockRemoveListeners = new Set<(e: RemoveEvent) => void>();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      replace: mockReplace,
      navigate: mockNavigate,
      goBack: mockGoBack,
      setOptions: mockSetOptions,
      addListener: (name: string, fn: (e: RemoveEvent) => void) => {
        if (name !== 'beforeRemove') return () => undefined;
        mockRemoveListeners.add(fn);
        return () => mockRemoveListeners.delete(fn);
      },
    }),
  };
});

/** Fire a navigation remove (e.g. a back gesture); true when a listener blocked it. */
async function fireBeforeRemove(type = 'GO_BACK'): Promise<boolean> {
  let prevented = false;
  const e = { data: { action: { type } }, preventDefault: () => (prevented = true) };
  await act(async () => mockRemoveListeners.forEach((fn) => fn(e)));
  return prevented;
}

/** Fire the Android hardware back button; true when a screen handled it. */
async function pressHardwareBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const fn of [...mockBackHandlers].reverse()) {
      if (fn()) {
        handled = true;
        break;
      }
    }
  });
  return handled;
}
const mockBackHandlers = new Set<() => boolean | null | undefined>();
jest
  .spyOn(BackHandler, 'addEventListener')
  .mockImplementation((_name, fn: () => boolean | null | undefined) => {
    mockBackHandlers.add(fn);
    return { remove: () => mockBackHandlers.delete(fn) };
  });

const mockOpenAuth = jest.fn();
jest.mock('react-native-inappbrowser-reborn', () => ({
  __esModule: true,
  default: {
    isAvailable: jest.fn(async () => true),
    openAuth: (...args: unknown[]) => mockOpenAuth(...args),
  },
}));

let authState: AuthState = { status: 'loading' };
function AuthProbe() {
  authState = useAuth().state;
  return null;
}

function useServer(url: string) {
  const r = handshakeReply(url);
  if (r === 'tls' || r.body === null) throw new Error('bad fixture');
  useOnboarding.getState().reset();
  useOnboarding.getState().setServerUrl(url);
  useOnboarding.getState().setHandshake(HandshakeResponse.parse(r.body));
}

beforeEach(() => {
  mockReplace.mockReset();
  mockNavigate.mockReset();
  mockOpenAuth.mockReset();
  authState = { status: 'loading' };
});

function renderSignIn() {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <AuthProbe />
        <SignIn />
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function signInWith(email: string, password: string) {
  await fireEvent.changeText(screen.getByTestId('input-email'), email);
  await fireEvent.changeText(screen.getByTestId('input-password'), password);
  await fireEvent.press(screen.getByTestId('btn-sign-in'));
}

it('signs in with email + password, stores the token and shows Connected', async () => {
  useServer('https://srv');
  await renderSignIn();
  expect(screen.getByText('srv')).toBeTruthy(); // server chip
  expect(screen.queryByTestId('btn-sso')).toBeNull(); // SSO off
  await signInWith('paul@example.com', 'hunter22');
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
  expect(authState).toEqual({
    status: 'authenticated',
    creds: expect.objectContaining({ serverUrl: 'https://srv', token: 'tok-test' }),
  });
  expect(useOnboarding.getState().account).toBe('paul@example.com');
});

it('shows the wrong-password error and stays signed out', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('paul@example.com', 'wrong');
  expect(await screen.findByText('Wrong email or password.')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(authState.status).not.toBe('authenticated');
});

it('too many attempts: shows how long to wait and never signs in or out', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('paul@example.com', 'limited');
  expect(await screen.findByText('Too many attempts. Try again in 2 minutes.')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(authState.status).not.toBe('authenticated');
  // Still on the sign-in form, ready to try again later.
  expect(screen.getByTestId('btn-sign-in')).toBeTruthy();
});

it('two-factor: too many attempts and a disabled account get friendly errors', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('totp@example.com', 'hunter22');
  expect(await screen.findByTestId('screen-two-factor')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('input-otp'), '999999');
  expect(await screen.findByText('Too many attempts. Try again in 30 seconds.')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('input-otp'), '111111');
  expect(
    await screen.findByText(
      "This sign-in can't be finished. The account may have been disabled. Go back and try again, or ask an admin.",
    ),
  ).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(authState.status).not.toBe('authenticated');
});

it('two-factor: a wrong code errors, a recovery code signs in', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('totp@example.com', 'hunter22');
  expect(await screen.findByTestId('screen-two-factor')).toBeTruthy();
  // Six digits auto-submit.
  await fireEvent.changeText(screen.getByTestId('input-otp'), '000000');
  expect(
    await screen.findByText("That code didn't match. Codes change every 30 seconds."),
  ).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-toggle-recovery'));
  await fireEvent.changeText(screen.getByTestId('input-recovery'), 'abcd2345efgh');
  expect(screen.getByTestId('input-recovery').props.value).toBe('ABCD-2345-EFGH');
  await fireEvent.press(screen.getByTestId('btn-verify'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
});

it('temporary password: choose a new one, then signed in', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('temp@example.com', 'hunter22');
  expect(await screen.findByTestId('screen-new-password')).toBeTruthy();
  const save = screen.getByTestId('btn-save-password');
  await fireEvent.changeText(screen.getByTestId('input-new-password'), 'Brand-new-pw1');
  await fireEvent.changeText(screen.getByTestId('input-confirm-password'), 'Brand-new-pw');
  expect(screen.getByText("Doesn't match.")).toBeTruthy();
  expect(save.props.accessibilityState?.disabled).toBe(true);
  await fireEvent.changeText(screen.getByTestId('input-confirm-password'), 'Brand-new-pw1');
  expect(screen.getByTestId('pw-strength').props.children).toBe('Strong');
  await fireEvent.press(screen.getByTestId('btn-save-password'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
});

it('hardware back and back gestures on two-factor return to the sign-in step', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('totp@example.com', 'hunter22');
  await screen.findByTestId('screen-two-factor');
  // iOS swipe-back is off on this step; it would leave the screen natively.
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
  expect(await pressHardwareBack()).toBe(true);
  expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
  expect(screen.getByTestId('input-email').props.value).toBe('totp@example.com');
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
  // On the sign-in step back leaves the screen as usual.
  expect(await pressHardwareBack()).toBe(false);
  expect(await fireBeforeRemove()).toBe(false);
});

it('leaving the screen from two-factor turns swipe-back on again', async () => {
  useServer('https://srv');
  const view = await renderSignIn();
  await signInWith('totp@example.com', 'hunter22');
  await screen.findByTestId('screen-two-factor');
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
  // E.g. OfflineGate swaps the flow out while the screen stays in the stack.
  await view.unmount();
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
});

it('a back action on the new-password step is caught and returns to sign-in', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('temp@example.com', 'hunter22');
  await screen.findByTestId('screen-new-password');
  expect(await fireBeforeRemove('POP')).toBe(true);
  expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
  // Finishing sign-in replaces the screen: that must never be blocked.
  await signInWith('temp@example.com', 'hunter22');
  await screen.findByTestId('screen-new-password');
  expect(await fireBeforeRemove('REPLACE')).toBe(false);
});

it('a reset (e.g. the root returning to onboarding) is never held on two-factor', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('totp@example.com', 'hunter22');
  await screen.findByTestId('screen-two-factor');
  expect(await fireBeforeRemove('RESET')).toBe(false);
});

it('two-factor then temporary password chains both steps', async () => {
  useServer('https://srv');
  await renderSignIn();
  await signInWith('totp-temp@example.com', 'hunter22');
  await screen.findByTestId('screen-two-factor');
  await fireEvent.changeText(screen.getByTestId('input-otp'), '123456');
  expect(await screen.findByTestId('screen-new-password')).toBeTruthy();
});

it('SSO also: password form, "or" divider and the server\'s SSO label', async () => {
  useServer('https://srv-both');
  await renderSignIn();
  expect(screen.getByTestId('input-email')).toBeTruthy();
  expect(screen.getByText('or')).toBeTruthy();
  expect(await screen.findByText('Sign in with Authentik')).toBeTruthy();
});

it('the Return key does not start a password sign-in while SSO is in progress', async () => {
  useServer('https://srv-both');
  let logins = 0;
  server.use(
    http.post('https://srv-both/api/mobile/auth/login', () => {
      logins += 1;
      return HttpResponse.json({ message: 'nope' }, { status: 401 });
    }),
  );
  // The in-app browser stays open: the SSO sign-in is still running.
  mockOpenAuth.mockReturnValue(new Promise(() => undefined));
  await renderSignIn();
  await fireEvent.changeText(screen.getByTestId('input-email'), 'paul@example.com');
  await fireEvent.changeText(screen.getByTestId('input-password'), 'hunter22');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-sso'));
  });
  await waitFor(() => expect(mockOpenAuth).toHaveBeenCalled());
  expect(screen.getByTestId('btn-sign-in').props.accessibilityState?.disabled).toBe(true);
  await act(async () => {
    await fireEvent(screen.getByTestId('input-password'), 'submitEditing');
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 100));
  });
  expect(logins).toBe(0);
});

it('SSO only: no password form, explains why, SSO opens the in-app browser', async () => {
  useServer('https://srv-sso');
  mockOpenAuth.mockResolvedValue({
    type: 'success',
    url: 'bookkeeprr://auth/callback?exchange=x1',
  });
  await renderSignIn();
  expect(screen.queryByTestId('input-email')).toBeNull();
  expect(screen.getByText('Email and password sign-in is turned off on this server.')).toBeTruthy();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-sso'));
  });
  expect(mockOpenAuth).toHaveBeenCalledWith(
    'https://srv-sso/api/auth/oidc/start?return_to=bookkeeprr%3A%2F%2Fauth%2Fcallback',
    'bookkeeprr://auth/callback',
    expect.anything(),
  );
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
});

it('reverse-proxy servers get the browser sign-in link to /login', async () => {
  useServer('https://srv-proxy');
  mockOpenAuth.mockResolvedValue({ type: 'cancel' });
  await renderSignIn();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-proxy-sign-in'));
  });
  expect(mockOpenAuth.mock.calls[0]?.[0]).toBe(
    'https://srv-proxy/login?return_to=bookkeeprr%3A%2F%2Fauth%2Fcallback',
  );
  expect(await screen.findByText('Sign-in was cancelled.')).toBeTruthy();
});

it('offers the QR shortcut and Change server', async () => {
  useServer('https://srv');
  await renderSignIn();
  await fireEvent.press(screen.getByTestId('btn-scan-instead'));
  expect(mockNavigate).toHaveBeenCalledWith('Scanner');
  await fireEvent.press(screen.getByTestId('server-chip'));
  expect(mockGoBack).toHaveBeenCalled();
});

describe('formatRecoveryCode', () => {
  it('upper-cases, strips junk and groups by four', () => {
    expect(formatRecoveryCode('ab')).toBe('AB');
    expect(formatRecoveryCode('abcd-2345 ef')).toBe('ABCD-2345-EF');
    expect(formatRecoveryCode('abcd2345efgh9999')).toBe('ABCD-2345-EFGH');
  });
});
