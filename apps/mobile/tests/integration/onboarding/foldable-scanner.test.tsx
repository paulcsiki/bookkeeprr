import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import Scanner from '@/screens/onboarding/Scanner';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useFoldStore } from '@/responsive/foldStore';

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

// The inner screen of a book-style foldable: near square, so the layout class is
// `foldable-unfolded` without the forced flag.
const HALF_OPENED_HORIZONTAL = {
  state: 'HALF_OPENED',
  orientation: 'HORIZONTAL',
  bounds: { left: 0, top: 440, right: 832, bottom: 440 },
  isSeparating: true,
  occlusionType: 'NONE',
};

function renderScanner(platform: KitPlatform = 'android') {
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
  mockWin.width = 832;
  mockWin.height = 880;
  useFoldStore.getState().setRaw(null);
});

it('flat unfolded: camera and steps in halves, no tabletop split', async () => {
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-fold')).toBeTruthy());
  expect(screen.queryByTestId('scanner-tabletop')).toBeNull();
  expect(screen.getByTestId('scanner-camera-area').props.style).toMatchObject({ bottom: 0 });
});

it('tabletop: camera above the fold, steps and controls below', async () => {
  useFoldStore.getState().setRaw(HALF_OPENED_HORIZONTAL);
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-tabletop')).toBeTruthy());
  expect(screen.queryByTestId('scanner-fold')).toBeNull();
  expect(screen.getByTestId('scanner-tabletop-top')).toContainElement(
    screen.getByTestId('scanner-frame'),
  );
  const bottom = screen.getByTestId('scanner-tabletop-bottom');
  expect(bottom).toContainElement(screen.getByText('Point the camera at the QR code'));
  expect(bottom).toContainElement(screen.getByTestId('scanner-steps'));
  expect(bottom).toContainElement(screen.getByTestId('btn-scanner-manual'));
  // The preview is confined to the top half (the fold is at y = 440).
  expect(screen.getByTestId('scanner-camera-area').props.style).toMatchObject({ height: 440 });
  await fireEvent.press(screen.getByTestId('btn-scanner-manual'));
  expect(mockNavigate).toHaveBeenCalledWith('ServerUrl');
});

it('keeps the camera mounted when the posture changes', async () => {
  await renderScanner();
  const camera = await screen.findByTestId('scanner-camera');
  await act(async () => {
    useFoldStore.getState().setRaw(HALF_OPENED_HORIZONTAL);
  });
  expect(screen.getByTestId('scanner-tabletop')).toBeTruthy();
  expect(screen.getByTestId('scanner-camera')).toBe(camera);
  await act(async () => {
    useFoldStore.getState().setRaw(null);
  });
  expect(screen.queryByTestId('scanner-tabletop')).toBeNull();
  expect(screen.getByTestId('scanner-camera')).toBe(camera);
});

it('a book-style (vertical hinge) half-open posture is not tabletop', async () => {
  useFoldStore.getState().setRaw({
    ...HALF_OPENED_HORIZONTAL,
    orientation: 'VERTICAL',
    bounds: { left: 416, top: 0, right: 416, bottom: 880 },
  });
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('scanner-fold')).toBeTruthy());
  expect(screen.queryByTestId('scanner-tabletop')).toBeNull();
});

it('the cover screen never shows tabletop, whatever the hinge says', async () => {
  mockWin.width = 390;
  mockWin.height = 844;
  useFoldStore.getState().setRaw(HALF_OPENED_HORIZONTAL);
  await renderScanner();
  await waitFor(() => expect(screen.getByTestId('screen-scanner')).toBeTruthy());
  expect(screen.queryByTestId('scanner-tabletop')).toBeNull();
});
