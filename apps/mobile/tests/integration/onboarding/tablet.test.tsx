import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import Welcome from '@/screens/onboarding/Welcome';
import ServerUrl from '@/screens/onboarding/ServerUrl';
import SignIn from '@/screens/onboarding/SignIn';
import NotSetUp from '@/screens/onboarding/NotSetUp';
import Setup from '@/screens/onboarding/Setup';
import Connected from '@/screens/onboarding/Connected';
import TrustCert from '@/screens/onboarding/TrustCert';
import { OfflineScreen } from '@/screens/onboarding/Offline';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useOnboarding } from '@/state/onboardingStore';
import { clearSetupDraft } from '@/state/setupDraft';
import { isTabletDevice } from '@/responsive/deviceKind';

// Tablet-sized window; the tests resize it for portrait.
const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      replace: jest.fn(),
      reset: jest.fn(),
      dispatch: jest.fn(),
      setOptions: jest.fn(),
      addListener: () => () => undefined,
    }),
    useRoute: () => ({ params: undefined }),
  };
});

const flat = (el: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(el.props.style as never) ?? {}) as Record<string, unknown>;

function renderTablet(ui: ReactElement, platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockWin.width = 1180;
  mockWin.height = 820;
  useOnboarding.getState().reset();
  useOnboarding.getState().setServerUrl('https://srv-new');
  clearSetupDraft();
  await AsyncStorage.clear();
});

describe('Welcome', () => {
  it('iPad: the tablet pitch with device copy, both entry points and the server help', async () => {
    await renderTablet(<Welcome />);
    expect(screen.getByText(/on a bigger page/)).toBeTruthy();
    expect(screen.getByText(/on your iPad, with progress synced/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('btn-scan-qr'));
    expect(mockNavigate).toHaveBeenCalledWith('Scanner');
    await fireEvent.press(screen.getByTestId('btn-get-started'));
    expect(mockNavigate).toHaveBeenCalledWith('ServerUrl');
    expect(screen.getByTestId('welcome-server-help')).toBeTruthy();
    for (const ty of ['manga', 'comic', 'novel', 'ebook', 'audio']) {
      expect(screen.getByTestId(`type-pill-${ty}`)).toBeTruthy();
    }
  });

  it('Android: says your tablet and uses pill buttons', async () => {
    await renderTablet(<Welcome />, 'android');
    expect(screen.getByText(/on your tablet, with progress synced/)).toBeTruthy();
    expect(flat(screen.getByTestId('btn-scan-qr')).borderRadius).toBe(999);
  });
});

describe('the flow frame', () => {
  it('landscape: a context pane with the lockup and copy beside the flow', async () => {
    await renderTablet(<ServerUrl />);
    expect(screen.getByTestId('onb-aside')).toBeTruthy();
    expect(screen.getByTestId('onb-aside-content')).toBeTruthy();
    expect(screen.getByText(/Your iPad connects to it over your home network/)).toBeTruthy();
    // The action sits right under the field, not in a pinned footer.
    expect(screen.getByTestId('btn-connect')).toBeTruthy();
    expect(screen.getByTestId('onb-progress').props.accessibilityLabel).toBe('Step 1 of 2');
  });

  it('portrait: the pane collapses to a cover band, copy hidden, same flow', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    await renderTablet(<ServerUrl />);
    expect(flat(screen.getByTestId('onb-aside')).height).toBeGreaterThanOrEqual(148);
    expect(screen.queryByTestId('onb-aside-content')).toBeNull();
    expect(screen.getByTestId('input-server-url')).toBeTruthy();
  });

  it('iPad: back is a glass chevron; Android: arrow, title and Step n of m', async () => {
    await renderTablet(<ServerUrl />);
    expect(screen.getByTestId('onb-back-glass')).toBeTruthy();
    expect(screen.queryByText('Step 1 of 2')).toBeNull();
  });

  it('Android: M3 bar with the title, step text and outlined field', async () => {
    await renderTablet(<ServerUrl />, 'android');
    expect(screen.queryByTestId('onb-back-glass')).toBeNull();
    expect(screen.getByText('Connect')).toBeTruthy();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    // The label sits in the outline (no label line above the field).
    expect(screen.getAllByText('Server address').length).toBe(1);
    await fireEvent.press(screen.getByTestId('onb-back'));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('unreachable copy names this iPad', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderTablet(<ServerUrl />);
    await fireEvent.changeText(screen.getByTestId('input-server-url'), 'https://nope.lan');
    await fireEvent.press(screen.getByTestId('btn-connect'));
    await waitFor(() => expect(screen.getByTestId('err-msg')).toBeTruthy());
    expect(screen.getByText(/that this iPad is on the same network/)).toBeTruthy();
  });
});

describe('Not set up', () => {
  it('iPad: set it up on this iPad, stacked full width', async () => {
    await renderTablet(<NotSetUp />);
    expect(screen.getByText('Set it up on this iPad')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('btn-setup-here'));
    expect(mockNavigate).toHaveBeenCalledWith('Setup');
    expect(screen.getByText(/Setup on this iPad is the same as the web wizard/)).toBeTruthy();
  });

  it('Android: this tablet, actions end-aligned with the confirming one last', async () => {
    await renderTablet(<NotSetUp />, 'android');
    expect(screen.getByText('Set it up on this tablet')).toBeTruthy();
    const actions = screen.getByTestId('btn-setup-here').parent!;
    expect(flat(actions).flexDirection).toBe('row-reverse');
  });
});

describe('Sign in', () => {
  it('landscape: the server card in the pane, no server chip', async () => {
    useOnboarding.getState().setServerUrl('https://srv');
    await renderTablet(<SignIn />);
    await waitFor(() => expect(screen.getByTestId('screen-sign-in')).toBeTruthy());
    expect(screen.getByTestId('onb-server-card')).toBeTruthy();
    expect(screen.queryByTestId('server-chip')).toBeNull();
  });

  it('portrait: the server chip in the form, no card', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    useOnboarding.getState().setServerUrl('https://srv');
    await renderTablet(<SignIn />);
    await waitFor(() => expect(screen.getByTestId('server-chip')).toBeTruthy());
    expect(screen.queryByTestId('onb-server-card')).toBeNull();
  });

  it('Android: a Change server text button beside Sign in', async () => {
    useOnboarding.getState().setServerUrl('https://srv');
    await renderTablet(<SignIn />, 'android');
    await waitFor(() => expect(screen.getByTestId('btn-change-server')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-change-server'));
    expect(mockGoBack).toHaveBeenCalled();
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  });
});

describe('Setup', () => {
  it('landscape: the four steps in the pane; only reached steps are tappable', async () => {
    await renderTablet(<Setup />);
    await waitFor(() => expect(screen.getByTestId('setup-steps')).toBeTruthy());
    expect(screen.getByText('First-run setup')).toBeTruthy();
    expect(screen.getByTestId('setup-step-1').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('setup-step-2').props.accessibilityState.disabled).toBe(true);
    // The wizard eyebrow is only for the single column.
    expect(screen.queryByTestId('setup-eyebrow')).toBeNull();
    expect(screen.getByTestId('input-setup-password')).toBeTruthy();
  });

  it('portrait: no step list, the eyebrow names the step', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    await renderTablet(<Setup />);
    await waitFor(() => expect(screen.getByTestId('setup-eyebrow')).toBeTruthy());
    expect(screen.queryByTestId('setup-steps')).toBeNull();
  });

  it('Android: the step name is the bar title with a Back text button', async () => {
    await renderTablet(<Setup />, 'android');
    await waitFor(() => expect(screen.getByTestId('btn-setup-back')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-setup-back'));
    expect(mockGoBack).toHaveBeenCalled();
  });
});

describe('Connected and Offline', () => {
  it('Connected: a centred pane with the sync copy in the context pane', async () => {
    await renderTablet(<Connected />);
    expect(screen.getByTestId('screen-connected')).toBeTruthy();
    expect(screen.getByTestId('btn-go-library')).toBeTruthy();
    expect(screen.getByTestId('btn-make-it-yours')).toBeTruthy();
    expect(screen.getByText(/now sync between this iPad and every other device/)).toBeTruthy();
  });

  it('Offline: no context pane and the platform network name', async () => {
    await renderTablet(<OfflineScreen />);
    expect(screen.queryByTestId('onb-aside')).toBeNull();
    expect(screen.getByText(/turn on cellular data/)).toBeTruthy();
  });

  it('Offline on Android says mobile data', async () => {
    await renderTablet(<OfflineScreen />, 'android');
    expect(screen.getByText(/turn on mobile data/)).toBeTruthy();
  });
});

describe('Trust certificate', () => {
  it('iPad: the form-sheet explainer with a close button and no fake trust step', async () => {
    await renderTablet(<TrustCert />);
    expect(screen.getByText('Self-signed certificate')).toBeTruthy();
    expect(screen.getByTestId('cert-explainer')).toBeTruthy();
    expect(screen.queryByTestId('cert-fingerprint')).toBeNull();
    expect(screen.queryByTestId('btn-trust')).toBeNull();
    await fireEvent.press(screen.getByTestId('btn-trust-close'));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('btn-cancel'));
    expect(mockGoBack).toHaveBeenCalledTimes(2);
    expect(useOnboarding.getState().certFingerprint).toBeNull();
  });

  it('Android: an M3 dialog over a scrim; the scrim and Got it dismiss, text buttons', async () => {
    await renderTablet(<TrustCert />, 'android');
    expect(screen.getByText("Can't connect securely")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('trust-cert-backdrop'));
    await fireEvent.press(screen.getByTestId('btn-cancel'));
    expect(mockGoBack).toHaveBeenCalledTimes(2);
    expect(flat(screen.getByTestId('btn-cancel')).backgroundColor).toBe('transparent');
  });
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
