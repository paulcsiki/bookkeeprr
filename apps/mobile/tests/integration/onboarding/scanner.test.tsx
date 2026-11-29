import { AppState, Platform } from 'react-native';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react-native';
import Scanner from '@/screens/onboarding/Scanner';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { pairFromLink, PairError } from '@/auth/pair';
import { requestCameraPermission } from '@/lib/camera-permission';

const mockReplace = jest.fn();
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ replace: mockReplace, goBack: jest.fn(), navigate: mockNavigate }),
  };
});

// A real `<Camera>` forwards a ref exposing `checkDeviceCameraAuthorizationStatus`
// (see Camera.ios.tsx) - the mock does the same so Scanner's iOS-only
// authorization polling can be driven from tests without a "function
// components cannot be given refs" warning.
jest.mock('react-native-camera-kit', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const checkDeviceCameraAuthorizationStatus = jest.fn(async () => true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function MockCamera(props: any, ref: any) {
    React.useImperativeHandle(ref, () => ({ checkDeviceCameraAuthorizationStatus }));
    return React.createElement(View, props);
  }
  const Camera = React.forwardRef(MockCamera);
  return { Camera, checkDeviceCameraAuthorizationStatus };
});

// Grab the mock function itself so individual tests can control what the
// iOS authorization check resolves to (default: authorized, matching every
// non-iOS-specific test's expectation that the camera just works).
const { checkDeviceCameraAuthorizationStatus: mockCheckIosAuth } = jest.requireMock(
  'react-native-camera-kit',
) as { checkDeviceCameraAuthorizationStatus: jest.Mock };

jest.mock('@/lib/camera-permission', () => ({
  requestCameraPermission: jest.fn(async () => 'granted'),
}));

jest.mock('@/auth/pair', () => {
  const actual = jest.requireActual('@/auth/pair');
  return { ...actual, pairFromLink: jest.fn() };
});

const CREDS = {
  serverUrl: 'https://bk.example.com',
  token: 'tok',
  refreshToken: 'ref',
  expiresAt: '2099-01-01T00:00:00.000Z',
  certFingerprint: null,
};
const LINK = 'bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=abc123';
// What the webapp shows after its QR refreshes: same server, new code.
const LINK_REFRESHED = 'bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=def456';
const UNREACHABLE = new PairError(
  'unreachable',
  "Couldn't reach https://bk.example.com from this device.",
);

// render() from @testing-library/react-native is async here (unlike DOM RTL);
// every call site below awaits it, matching the other onboarding screen tests.
function renderScanner() {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <Scanner />
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function scan(value: string): Promise<void> {
  const camera = await screen.findByTestId('scanner-camera');
  await act(async () => {
    camera.props.onReadCode({ nativeEvent: { codeStringValue: value, codeFormat: 'qr' } });
  });
}

// `getByTestId` resolves to the host view `Pressable` renders, which does not
// carry a literal `onPress` prop (Pressable converts it into internal
// responder/click handlers, same as `fireEvent`'s own dispatcher finds when it
// falls back to walking the fiber tree). Walk the underlying React fiber - the
// composite `Pressable` a few levels up still has the real `onPress` from
// JSX - so a test can invoke the real handler directly. Needed below to fire
// two presses inside a single `act()`, which two separate `fireEvent.press()`
// calls cannot do: React rejects overlapping act() calls.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function onPressHandlerOf(instance: any): () => void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fiber: any = instance.unstable_fiber;
  while (fiber !== null && fiber !== undefined) {
    if (typeof fiber.memoizedProps?.onPress === 'function') {
      return fiber.memoizedProps.onPress;
    }
    fiber = fiber.return;
  }
  throw new Error('No onPress handler found on the fiber chain');
}

beforeEach(() => {
  jest.clearAllMocks();
  (requestCameraPermission as jest.Mock).mockResolvedValue('granted');
  mockCheckIosAuth.mockResolvedValue(true);
  (pairFromLink as jest.Mock).mockResolvedValue(CREDS);
});

it('renders the viewfinder once permission is granted', async () => {
  await renderScanner();
  expect(screen.getByTestId('screen-scanner')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('scanner-camera')).toBeTruthy());
});

it('pairs and lands on Connected', async () => {
  await renderScanner();
  await scan(LINK);
  await waitFor(() =>
    expect(pairFromLink).toHaveBeenCalledWith('https://bk.example.com', 'abc123', null),
  );
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
});

it('pairs once even though onReadCode fires repeatedly', async () => {
  await renderScanner();
  await scan(LINK);
  await scan(LINK);
  await scan(LINK);
  await waitFor(() => expect(pairFromLink).toHaveBeenCalledTimes(1));
});

it('ignores a QR that is not a bookkeeprr pair link', async () => {
  await renderScanner();
  await scan('https://example.com/some-other-qr');
  expect(pairFromLink).not.toHaveBeenCalled();
  expect(screen.queryByTestId('scanner-error')).toBeNull();
});

it('shows the expiry message and allows another scan', async () => {
  (pairFromLink as jest.Mock).mockRejectedValueOnce(
    new PairError(
      'expired',
      'This code expired. Refresh the QR code on your server and scan again.',
    ),
  );
  await renderScanner();
  await scan(LINK);
  await waitFor(() => expect(screen.getByTestId('scanner-error')).toBeTruthy());
  expect(screen.getByText(/This code expired/i)).toBeTruthy();

  // The spent code still in frame is ignored, not re-redeemed.
  await scan(LINK);
  expect(pairFromLink).toHaveBeenCalledTimes(1);

  // The refreshed QR carries a new code, which is accepted.
  (pairFromLink as jest.Mock).mockResolvedValueOnce(CREDS);
  await scan(LINK_REFRESHED);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
  expect(pairFromLink).toHaveBeenLastCalledWith('https://bk.example.com', 'def456', null);
});

it('offers the trust-certificate route on a TLS failure', async () => {
  (pairFromLink as jest.Mock).mockRejectedValueOnce(
    new PairError('tls', "This server's certificate isn't trusted by your device."),
  );
  await renderScanner();
  await scan(LINK);
  await waitFor(() => expect(screen.getByTestId('btn-scanner-trust-cert')).toBeTruthy());
});

it('shows a recovery path when permission is blocked', async () => {
  (requestCameraPermission as jest.Mock).mockResolvedValue('blocked');
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('btn-open-settings')).toBeTruthy());
  expect(screen.getByTestId('btn-scanner-manual')).toBeTruthy();
  expect(screen.queryByTestId('scanner-camera')).toBeNull();
});

it('shows the same recovery path for a plain "denied" permission result', async () => {
  // 'denied' and 'blocked' are distinct CameraPermission values (the user can
  // recover from 'denied' by re-prompting, but not from 'blocked'), yet the
  // screen intentionally renders the same recovery UI for both today.
  (requestCameraPermission as jest.Mock).mockResolvedValue('denied');
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('btn-open-settings')).toBeTruthy());
  expect(screen.getByTestId('btn-scanner-manual')).toBeTruthy();
  expect(screen.queryByTestId('scanner-camera')).toBeNull();
});

it('pressing "Try again" twice in rapid succession pairs only once more', async () => {
  // 'unreachable' fails at the handshake, before the code is sent, so the
  // same code is still valid to retry.
  (pairFromLink as jest.Mock).mockRejectedValueOnce(UNREACHABLE);
  await renderScanner();
  await scan(LINK);
  await waitFor(() => expect(screen.getByTestId('btn-scan-retry')).toBeTruthy());
  expect(pairFromLink).toHaveBeenCalledTimes(1);

  // Hang the retry's pairFromLink call so a second tap can land while the
  // first is still in flight - the exact race the single-use guard exists to
  // close.
  let resolveRetry: (value: typeof CREDS) => void = () => {};
  (pairFromLink as jest.Mock).mockImplementationOnce(
    () =>
      new Promise<typeof CREDS>((resolve) => {
        resolveRetry = resolve;
      }),
  );

  const retryBtn = screen.getByTestId('btn-scan-retry');
  // Two genuinely-overlapping fireEvent.press() calls are not something React
  // supports (it errors "overlapping act() calls" if a second one starts
  // before the first's flush completes) - and by the time a first press is
  // fully awaited, the screen has already re-rendered with the button
  // disabled, which would make a second fireEvent.press a no-op for the wrong
  // reason (RNTL's own disabled-check, not our guard). To exercise the actual
  // race - two taps landing before either has caused a re-render, exactly
  // like a real double-tap - invoke the real onPress handler from the real
  // rendered button twice inside a single act().
  const press = onPressHandlerOf(retryBtn);
  await act(async () => {
    press();
    press();
  });

  // Both taps have already been dispatched synchronously - only the first
  // should have reached pairFromLink.
  expect(pairFromLink).toHaveBeenCalledTimes(2); // 1 initial failure + 1 retry, not 2 retries

  await act(async () => {
    resolveRetry(CREDS);
  });
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
  expect(pairFromLink).toHaveBeenCalledTimes(2);
});

it('pressing "Try again" once after a failure succeeds and navigates to Connected', async () => {
  // 'unreachable' fails at the handshake, before the code is sent, so the
  // same code is still valid to retry.
  (pairFromLink as jest.Mock).mockRejectedValueOnce(UNREACHABLE);
  await renderScanner();
  await scan(LINK);
  await waitFor(() => expect(screen.getByTestId('btn-scan-retry')).toBeTruthy());

  (pairFromLink as jest.Mock).mockResolvedValueOnce(CREDS);
  await fireEvent.press(screen.getByTestId('btn-scan-retry'));

  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
  expect(pairFromLink).toHaveBeenCalledTimes(2);
});

it('does not auto-retry the same unspent code while its error is showing', async () => {
  (pairFromLink as jest.Mock).mockRejectedValueOnce(UNREACHABLE);
  await renderScanner();
  await scan(LINK);
  await waitFor(() => expect(screen.getByTestId('scanner-error')).toBeTruthy());

  // camera-kit keeps firing while the QR stays in frame.
  await scan(LINK);
  await scan(LINK);
  expect(pairFromLink).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('scanner-error')).toBeTruthy();
  expect(screen.getByText('Try again')).toBeTruthy();
});

it.each([
  ['expired', 'This code expired. Refresh the QR code on your server and scan again.'],
  ['unknown', 'Sign-in failed. Refresh the QR code on your server and scan again.'],
] as const)(
  'after a %s failure the spent code is never re-submitted: "Scan again" just resumes scanning',
  async (kind, message) => {
    (pairFromLink as jest.Mock).mockRejectedValueOnce(new PairError(kind, message));
    await renderScanner();
    await scan(LINK);
    await waitFor(() => expect(screen.getByText('Scan again')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('btn-scan-retry'));
    expect(screen.queryByTestId('scanner-error')).toBeNull();

    // Still in frame after the error is dismissed: still ignored.
    await scan(LINK);
    expect(pairFromLink).toHaveBeenCalledTimes(1);
  },
);

it('treats a failure after a successful exchange (signIn throwing) as a spent code', async () => {
  (pairFromLink as jest.Mock).mockResolvedValueOnce(CREDS);
  const { tokenStore } = jest.requireActual('@/auth/token-store');
  const save = jest.spyOn(tokenStore, 'save').mockRejectedValueOnce(new Error('keychain'));
  await renderScanner();
  await scan(LINK);
  await waitFor(() => expect(screen.getByText('Scan again')).toBeTruthy());
  await scan(LINK);
  expect(pairFromLink).toHaveBeenCalledTimes(1);
  save.mockRestore();
});

it('has no retry button - and cannot call pairFromLink - when nothing has ever been scanned', async () => {
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-camera')).toBeTruthy());
  // retry()'s "nothing scanned yet" early return (`lastScanRef.current ===
  // null`) guards a state that can only exist before any code has ever been
  // decoded - and at that point `failure` is also still null, so "Try again"
  // isn't rendered and there is nothing to press. This documents the
  // invariant directly: mounting alone must never call pairFromLink.
  expect(screen.queryByTestId('btn-scan-retry')).toBeNull();
  expect(pairFromLink).not.toHaveBeenCalled();
});

it('renders "Set up manually" beneath the viewfinder even when the camera is showing, exactly once (regression: finding 4a)', async () => {
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-camera')).toBeTruthy());
  expect(screen.getAllByTestId('btn-scanner-manual')).toHaveLength(1);
  await fireEvent.press(screen.getByTestId('btn-scanner-manual'));
  expect(mockNavigate).toHaveBeenCalledWith('ServerUrl');
});

it('"Where\'s the code?" opens the help sheet and "Got it" closes it', async () => {
  await renderScanner();
  expect(screen.getByText("Where's the code?")).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-scanner-help'));
  expect(await screen.findByText('Find the code on the web')).toBeTruthy();
  expect(screen.getByText('Choose Sign in another device. A QR code appears.')).toBeTruthy();
  expect(screen.getByText('Codes work once and expire after 5 minutes.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-scanner-help-done'));
  await waitFor(() => expect(screen.queryByText('Find the code on the web')).toBeNull());
});

it('denied camera shows the "Camera access is off" screen with both ways forward', async () => {
  (requestCameraPermission as jest.Mock).mockResolvedValue('blocked');
  await renderScanner();
  await waitFor(() => expect(screen.getByText('Camera access is off')).toBeTruthy());
  expect(screen.getByTestId('btn-open-settings')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-scanner-manual'));
  expect(mockNavigate).toHaveBeenCalledWith('ServerUrl');
});

it('does not duplicate "Set up manually" when the permission-denied notice is already showing (regression: finding 4a)', async () => {
  (requestCameraPermission as jest.Mock).mockResolvedValue('denied');
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-permission-denied')).toBeTruthy());
  expect(screen.getAllByTestId('btn-scanner-manual')).toHaveLength(1);
});

describe('iOS camera authorization (regression: finding 4b)', () => {
  const origOS = Platform.OS;
  let appStateCb: ((status: string) => void) | null;

  beforeEach(() => {
    (Platform as { OS: string }).OS = 'ios';
    appStateCb = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
      appStateCb = cb as (status: string) => void;
      return { remove: jest.fn() } as never;
    });
  });

  afterEach(() => {
    (Platform as { OS: string }).OS = origOS;
    jest.restoreAllMocks();
  });

  it('shows the permission-denied notice, without unmounting the camera, when the status check reports an explicit denial', async () => {
    mockCheckIosAuth.mockResolvedValue(false);
    await renderScanner();
    await waitFor(() => expect(screen.getByTestId('scanner-permission-denied')).toBeTruthy());
    // Unlike the Android (PermissionsAndroid) denial path, the camera stays
    // mounted underneath the notice so its ref keeps working for the
    // recovery check below.
    expect(screen.getByTestId('scanner-camera')).toBeTruthy();
  });

  it('recovers when the app returns to the foreground and the check now reports authorized', async () => {
    mockCheckIosAuth.mockResolvedValue(false);
    await renderScanner();
    await waitFor(() => expect(screen.getByTestId('scanner-permission-denied')).toBeTruthy());

    mockCheckIosAuth.mockResolvedValue(true);
    await act(async () => {
      appStateCb?.('active');
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.queryByTestId('scanner-permission-denied')).toBeNull());
    expect(screen.getByTestId('scanner-camera')).toBeTruthy();
  });

  it('leaves the camera visible when the status check is still undecided (-1)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockCheckIosAuth.mockResolvedValue(-1 as any);
    await renderScanner();
    await waitFor(() => expect(screen.getByTestId('scanner-camera')).toBeTruthy());
    expect(screen.queryByTestId('scanner-permission-denied')).toBeNull();
  });

  it('degrades to "assume granted" when the ref method throws, rather than locking the user out', async () => {
    mockCheckIosAuth.mockRejectedValue(new Error('not implemented'));
    await renderScanner();
    await waitFor(() => expect(screen.getByTestId('scanner-camera')).toBeTruthy());
    expect(screen.queryByTestId('scanner-permission-denied')).toBeNull();
  });

  it('does not run the iOS check on Android', async () => {
    (Platform as { OS: string }).OS = 'android';
    mockCheckIosAuth.mockResolvedValue(false);
    await renderScanner();
    await waitFor(() => expect(screen.getByTestId('scanner-camera')).toBeTruthy());
    expect(mockCheckIosAuth).not.toHaveBeenCalled();
  });
});
