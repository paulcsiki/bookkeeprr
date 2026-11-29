import { StyleSheet } from 'react-native';
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import UserProfile from '@/screens/profile/UserProfile';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, TabBarInsetProvider, type KitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { server } from '../../mocks/server';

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

// Tablet-sized window; the tests resize it for portrait.
const mockWin = { width: 1180, height: 820 };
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

function renderScreen(node: ReactNode, platform: KitPlatform = 'ios') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>{node}</QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

function setOnline(v: boolean) {
  useConnectivity.setState({ deviceOnline: v, serverReachable: v });
}

beforeEach(async () => {
  await AsyncStorage.clear();
  mockWin.width = 1180;
  mockWin.height = 820;
  mockGoBack.mockClear();
  mockTabDispatch.mockClear();
  setOnline(true);
});

it('both panes end clear of the audiobook mini player', async () => {
  await renderScreen(
    <TabBarInsetProvider value={{ overlay: 98 }}>
      <UserProfile />
    </TabBarInsetProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('profile-main')).toBeTruthy());
  for (const id of ['profile-aside', 'profile-main']) {
    expect(
      StyleSheet.flatten(screen.getByTestId(id).props.contentContainerStyle).paddingBottom,
    ).toBe(98 + 16);
  }
});

it('landscape: identity column beside the sections, in a tablet header', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByTestId('tablet-push-header')).toBeTruthy();
  expect(screen.getByTestId('profile-split')).toBeTruthy();
  expect(screen.getByTestId('profile-aside')).toBeTruthy();
  expect(screen.getByTestId('profile-main')).toBeTruthy();
  // The same content as the phone.
  expect(screen.getByTestId('profile-stat-rank')).toHaveTextContent(/#1 of 4/);
  expect(screen.getByTestId('profile-name')).toHaveTextContent('paul');
  for (const id of [
    'profile-reading',
    'profile-activity',
    'profile-format',
    'profile-trend',
    'profile-heatmap',
    'profile-finished',
  ]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  // Day counts sit in the heatmap header on tablets.
  expect(screen.getByTestId('profile-heat-active')).toHaveTextContent(/Active 122d/);
});

it('portrait: one column with the same order, no split', async () => {
  mockWin.width = 820;
  mockWin.height = 1180;
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.queryByTestId('profile-split')).toBeNull();
  expect(screen.getByTestId('profile-content')).toBeTruthy();
  expect(screen.getByTestId('profile-finished')).toBeTruthy();
});

it('back goes back and the edit action opens Account in Settings', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockGoBack).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('profile-edit'));
  expect(mockTabDispatch).toHaveBeenCalled();
});

it('Android: arrow back and no glass', async () => {
  await renderScreen(<UserProfile />, 'android');
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.queryByTestId('back-button-glass')).toBeNull();
});

it('error state keeps the retry and hides the edit action', async () => {
  server.use(http.get('https://srv/api/profile/1', () => new HttpResponse(null, { status: 500 })));
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-error')).toBeTruthy());
  expect(screen.getByTestId('profile-retry')).toBeTruthy();
  expect(screen.queryByTestId('profile-edit')).toBeNull();
});

it('offline with data shows the banner above the columns', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  setOnline(false);
  await waitFor(() => expect(screen.getByTestId('profile-offline')).toBeTruthy());
});
