import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Welcome from '@/screens/onboarding/Welcome';
import Scanner from '@/screens/onboarding/Scanner';
import SignIn from '@/screens/onboarding/SignIn';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useFoldStore } from '@/responsive/foldStore';
import { useOnboarding } from '@/state/onboardingStore';
import { HandshakeResponse } from '@/api/schemas';
import { handshakeReply } from '../../mocks/onboarding-fixtures';

// Folded cover screen 390x844 (phone) <-> unfolded inner screen 832x880
// (foldable-unfolded, two panes at the fold).
const mockWin = { width: 832, height: 880 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      replace: jest.fn(),
      goBack: jest.fn(),
      navigate: mockNavigate,
      setOptions: jest.fn(),
      addListener: () => () => undefined,
    }),
  };
});

jest.mock('react-native-camera-kit', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function MockCamera(props: any, ref: any) {
    React.useImperativeHandle(ref, () => ({
      checkDeviceCameraAuthorizationStatus: async () => true,
    }));
    return React.createElement(View, props);
  }
  return { Camera: React.forwardRef(MockCamera) };
});
jest.mock('@/lib/camera-permission', () => ({
  requestCameraPermission: jest.fn(async () => 'granted'),
}));

const FOLDED = { width: 390, height: 844 };
const UNFOLDED = { width: 832, height: 880 };
function size(s: { width: number; height: number }) {
  mockWin.width = s.width;
  mockWin.height = s.height;
}

function wrap(node: React.ReactNode, platform: KitPlatform = 'ios') {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>{node}</AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  size(UNFOLDED);
  useFoldStore.getState().setRaw(null);
});

describe('Welcome', () => {
  it('folded: the phone welcome', async () => {
    size(FOLDED);
    await render(wrap(<Welcome />));
    expect(screen.getByText(/in your pocket/)).toBeTruthy();
    expect(screen.queryByTestId('welcome-pitch-half')).toBeNull();
  });

  it('unfolded: the pitch is the right half, 40px headline, this iPhone copy', async () => {
    await render(wrap(<Welcome />));
    const half = screen.getByTestId('welcome-pitch-half');
    // The fold is the window centre (416) when no hinge data exists.
    expect(half.props.style).toMatchObject({ marginLeft: 416 });
    expect(screen.getByText(/on a bigger page/)).toBeTruthy();
    expect(screen.getByText(/on your iPhone, with progress synced/)).toBeTruthy();
    expect(screen.getByText(/on a bigger page/).props.style).toMatchObject({ fontSize: 40 });
  });

  it('unfolded with a hinge gap: the pitch starts after the hinge', async () => {
    useFoldStore.getState().setRaw({
      state: 'FLAT',
      orientation: 'VERTICAL',
      bounds: { left: 400, top: 0, right: 432, bottom: 880 },
      isSeparating: true,
      occlusionType: 'FULL',
    });
    await render(wrap(<Welcome />));
    expect(screen.getByTestId('welcome-pitch-half').props.style).toMatchObject({ marginLeft: 432 });
  });

  it('a narrow unfolded window ends the cover wall in a solid band', async () => {
    mockWin.width = 640;
    mockWin.height = 700;
    await render(wrap(<Welcome />));
    expect(screen.getByTestId('onb-wall-band')).toBeTruthy();
    expect(screen.queryByTestId('welcome-pitch-half')).toBeNull();
  });

  it('follows fold and unfold and the entry points work in both', async () => {
    size(FOLDED);
    const { rerender } = await render(wrap(<Welcome />));
    expect(screen.queryByTestId('welcome-pitch-half')).toBeNull();
    size(UNFOLDED);
    await rerender(wrap(<Welcome />));
    expect(screen.getByTestId('welcome-pitch-half')).toBeTruthy();
    expect(screen.getByTestId('screen-welcome')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('btn-scan-qr'));
    expect(mockNavigate).toHaveBeenCalledWith('Scanner');
    size(FOLDED);
    await rerender(wrap(<Welcome />));
    expect(screen.queryByTestId('welcome-pitch-half')).toBeNull();
  });
});

describe('Scanner', () => {
  it('unfolded flat: frame in the left half, steps in the right, cut at the fold', async () => {
    await render(wrap(<Scanner />, 'android'));
    await waitFor(() => expect(screen.getByTestId('scanner-fold')).toBeTruthy());
    expect(screen.getByTestId('scanner-fold-left')).toContainElement(
      screen.getByTestId('scanner-frame'),
    );
    const right = screen.getByTestId('scanner-fold-right');
    expect(right).toContainElement(screen.getByTestId('scanner-steps'));
    expect(right).toContainElement(screen.getByTestId('btn-scanner-manual'));
    expect(screen.getByTestId('scanner-frame').props.style).toMatchObject({ maxWidth: 320 });
    expect(screen.getByText(/this phone in to your server|signs this phone in/)).toBeTruthy();
  });

  it('narrow unfolded window: one scrolling column with a smaller frame', async () => {
    mockWin.width = 640;
    mockWin.height = 700;
    await render(wrap(<Scanner />));
    await waitFor(() => expect(screen.getByTestId('scanner-fold-column')).toBeTruthy());
    expect(screen.queryByTestId('scanner-fold')).toBeNull();
    expect(screen.getByTestId('scanner-frame').props.style).toMatchObject({ maxWidth: 240 });
  });

  it('folded: the phone scanner with the help sheet button', async () => {
    size(FOLDED);
    await render(wrap(<Scanner />));
    await waitFor(() => expect(screen.getByTestId('btn-scanner-help')).toBeTruthy());
    expect(screen.queryByTestId('scanner-fold')).toBeNull();
    expect(screen.queryByTestId('scanner-tablet')).toBeNull();
  });

  it('keeps the camera mounted across fold and unfold', async () => {
    size(FOLDED);
    const { rerender } = await render(wrap(<Scanner />));
    const camera = await screen.findByTestId('scanner-camera');
    size(UNFOLDED);
    await rerender(wrap(<Scanner />));
    expect(screen.getByTestId('scanner-fold')).toBeTruthy();
    expect(screen.getByTestId('scanner-camera')).toBe(camera);
    size(FOLDED);
    await rerender(wrap(<Scanner />));
    expect(screen.getByTestId('scanner-camera')).toBe(camera);
    await act(async () => undefined);
  });
});

describe('Sign in', () => {
  function useServer(url: string) {
    const r = handshakeReply(url);
    if (r === 'tls' || r.body === null) throw new Error('bad fixture');
    useOnboarding.getState().reset();
    useOnboarding.getState().setServerUrl(url);
    useOnboarding.getState().setHandshake(HandshakeResponse.parse(r.body));
  }

  it('context pane is the left half unfolded; typed email survives fold and unfold', async () => {
    useServer('https://srv.example');
    size(FOLDED);
    const { rerender } = await render(wrap(<SignIn />));
    expect(screen.queryByTestId('onb-aside')).toBeNull();
    const email = await screen.findByTestId('input-email');
    await fireEvent.changeText(email, 'paul@example.com');

    size(UNFOLDED);
    await rerender(wrap(<SignIn />));
    expect(screen.getByTestId('onb-aside').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 416 })]),
    );
    expect(screen.getByTestId('input-email').props.value).toBe('paul@example.com');

    size(FOLDED);
    await rerender(wrap(<SignIn />));
    expect(screen.queryByTestId('onb-aside')).toBeNull();
    expect(screen.getByTestId('input-email').props.value).toBe('paul@example.com');
  });

  it('a hinge gap pushes the flow pane past the hinge', async () => {
    useServer('https://srv.example');
    useFoldStore.getState().setRaw({
      state: 'FLAT',
      orientation: 'VERTICAL',
      bounds: { left: 400, top: 0, right: 432, bottom: 880 },
      isSeparating: true,
      occlusionType: 'FULL',
    });
    await render(wrap(<SignIn />));
    await screen.findByTestId('input-email');
    expect(screen.getByTestId('onb-aside').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 400 })]),
    );
  });
});
