import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import Scanner from '@/screens/onboarding/Scanner';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { requestCameraPermission } from '@/lib/camera-permission';
import { isTabletDevice } from '@/responsive/deviceKind';

const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ replace: jest.fn(), goBack: jest.fn(), navigate: mockNavigate }),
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

function renderScanner(platform: KitPlatform = 'ios') {
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <Scanner />
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWin.width = 1180;
  mockWin.height = 820;
});

it('landscape: the frame beside the title and the always-visible steps', async () => {
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-tablet')).toBeTruthy());
  expect(screen.getByText('Point the camera at the QR code')).toBeTruthy();
  expect(
    screen.getByText('It signs this iPad in to your server. No password needed.'),
  ).toBeTruthy();
  expect(screen.getByTestId('scanner-steps')).toBeTruthy();
  expect(screen.getByText('Open your avatar menu, then Account.')).toBeTruthy();
  // The phone's help sheet button is not needed.
  expect(screen.queryByTestId('btn-scanner-help')).toBeNull();
  await fireEvent.press(screen.getByTestId('btn-scanner-manual'));
  expect(mockNavigate).toHaveBeenCalledWith('ServerUrl');
});

it('portrait: the same content stacked', async () => {
  mockWin.width = 820;
  mockWin.height = 1180;
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-tablet')).toBeTruthy());
  expect(screen.getByTestId('scanner-steps')).toBeTruthy();
  expect(screen.getByTestId('scanner-frame')).toBeTruthy();
});

it('Android denied: allow it in app settings, text button for the address', async () => {
  (requestCameraPermission as jest.Mock).mockResolvedValueOnce('denied');
  await renderScanner('android');
  await waitFor(() => expect(screen.getByTestId('scanner-permission-denied')).toBeTruthy());
  expect(screen.getByText('Open app settings')).toBeTruthy();
  expect(screen.getByText(/Allow it in app settings, or enter the server address/)).toBeTruthy();
  expect(screen.queryByTestId('onb-aside')).toBeNull();
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
