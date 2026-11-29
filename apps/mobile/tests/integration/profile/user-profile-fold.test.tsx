import { View } from 'react-native';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import UserProfile from '@/screens/profile/UserProfile';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { useFoldStore } from '@/responsive/foldStore';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

// Unfolded inner screen; tests fold to the 390x844 cover screen.
const mockWin = { width: 832, height: 880 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockTabNavigate = jest.fn();
const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      push: jest.fn(),
      goBack: mockGoBack,
      canGoBack: () => true,
      getParent: () => ({ navigate: mockTabNavigate, dispatch: mockTabDispatch }),
    }),
    useRoute: () => ({ params: { userId: 2 }, key: 'mock-route', name: 'UserProfile' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useIsFocused: () => true,
    useNavigationState: () => undefined,
  };
});

const FOLDED = { width: 390, height: 844 };
const UNFOLDED = { width: 832, height: 880 };
function size(s: { width: number; height: number }) {
  mockWin.width = s.width;
  mockWin.height = s.height;
}

function tree(platform: KitPlatform, qc: QueryClient) {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <UserProfile />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>
  );
}
async function mount(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const r = await render(tree(platform, qc));
  return { ...r, again: () => r.rerender(tree(platform, qc)) };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  size(UNFOLDED);
  mockGoBack.mockClear();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  useFoldStore.getState().setRaw(null);
});

it('folded (390x844): the phone profile, one column, no split', async () => {
  size(FOLDED);
  await mount();
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.queryByTestId('profile-split')).toBeNull();
  expect(screen.queryByTestId('tablet-push-header')).toBeNull();
  expect(screen.getByTestId('profile-finished')).toBeTruthy();
});

it('unfolded (832x880): identity in the left half, stats in the right, cut at the fold', async () => {
  await mount();
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByTestId('tablet-push-header')).toBeTruthy();
  expect(screen.getByTestId('profile-split-left')).toContainElement(
    screen.getByTestId('profile-header'),
  );
  const right = screen.getByTestId('profile-split-right');
  for (const id of ['profile-reading', 'profile-activity', 'profile-format', 'profile-heatmap']) {
    expect(right).toContainElement(screen.getByTestId(id));
  }
  // The same content as the phone.
  expect(screen.getByTestId('profile-stat-rank')).toHaveTextContent(/#1 of 4/);
});

it('a hinge gap leaves the space between the halves empty', async () => {
  useFoldStore.getState().setRaw({
    state: 'FLAT',
    orientation: 'VERTICAL',
    bounds: { left: 400, top: 0, right: 432, bottom: 880 },
    isSeparating: true,
    occlusionType: 'FULL',
  });
  // The split measures itself in window space; the host mock has no layout.
  const spy = jest
    .spyOn(View.prototype, 'measureInWindow')
    .mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
      cb(0, 0, 832, 880),
    );
  await mount();
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  await act(async () => {
    screen
      .getByTestId('profile-split')
      .props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 832, height: 880 } } });
  });
  await waitFor(() => expect(screen.getByTestId('profile-split-hinge')).toBeTruthy());
  spy.mockRestore();
});

it('a narrow unfolded window (below 700) is one column in the tablet header', async () => {
  size({ width: 640, height: 700 });
  await mount();
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.queryByTestId('profile-split')).toBeNull();
  expect(screen.getByTestId('tablet-push-header')).toBeTruthy();
});

it('keeps its data and the actions across fold and unfold', async () => {
  size(FOLDED);
  const m = await mount();
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByTestId('profile-name')).toHaveTextContent('paul');

  size(UNFOLDED);
  await m.again();
  expect(screen.getByTestId('profile-split')).toBeTruthy();
  expect(screen.getByTestId('screen-user-profile')).toBeTruthy();
  expect(screen.getByTestId('profile-name')).toHaveTextContent('paul');
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockGoBack).toHaveBeenCalledTimes(1);

  size(FOLDED);
  await m.again();
  expect(screen.queryByTestId('profile-split')).toBeNull();
  expect(screen.getByTestId('screen-user-profile')).toBeTruthy();
  expect(screen.getByTestId('profile-edit')).toBeTruthy();
});

it('Android unfolded: arrow back, no glass', async () => {
  await mount('android');
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByTestId('profile-split')).toBeTruthy();
  expect(screen.queryByTestId('back-button-glass')).toBeNull();
});
