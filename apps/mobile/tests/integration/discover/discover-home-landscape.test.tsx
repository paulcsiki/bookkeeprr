import { useWindowDimensions } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
const mockDims = useWindowDimensions as unknown as jest.Mock;

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: jest.fn() }),
      setParams: jest.fn(),
    }),
    useRoute: () => ({ params: undefined }),
  };
});
jest.mock('@/api/hooks/useDiscoverBrowse', () => ({
  useDiscoverBrowse: () => ({
    data: { rows: [], providerErrors: [] },
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  }),
}));
jest.mock('@/api/hooks/useDiscoverSources', () => ({
  useDiscoverSources: () => ({
    data: { sources: [{ id: 'anilist', label: 'AniList', configured: true, enabled: true }] },
    refetch: jest.fn(),
  }),
}));
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({
    data: [{ id: 1, name: 'Default', isDefault: true }],
    isLoading: false,
  }),
  defaultProfileId: (p: { id: number }[] | undefined) => p?.[0]?.id,
}));
jest.mock('@/screens/discover/DiscoverDetailSheet', () => ({ DiscoverDetailSheet: () => null }));
jest.mock('@/api/hooks/useMe', () => ({ useMe: () => ({ data: { role: 'admin' } }) }));

import DiscoverHome from '@/screens/discover/DiscoverHome';

const render800x360 = async (size: { width: number; height: number }) => {
  mockDims.mockReturnValue({ ...size, scale: 1, fontScale: 1 });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  await render(
    <ThemeProvider>
      <SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 0, left: 0, right: 0 }}>
        <KitPlatformProvider platform="android">
          <DiscoverHome />
        </KitPlatformProvider>
      </SafeAreaInsetsContext.Provider>
    </ThemeProvider>,
  );
};

const scrollPastTitle = () =>
  fireEvent.scroll(screen.getByTestId('screen-discover-scroll'), {
    nativeEvent: {
      contentOffset: { x: 0, y: 200 },
      contentSize: { width: 800, height: 3000 },
      layoutMeasurement: { width: 800, height: 360 },
    },
  });

it('landscape phone: no compact title bar, a status-bar scrim once scrolled', async () => {
  await render800x360({ width: 800, height: 360 });
  await scrollPastTitle();
  expect(screen.queryByTestId('compact-title-bar')).toBeNull();
  expect(screen.getByTestId('landscape-status-scrim')).toBeTruthy();
});

it('portrait phone keeps the compact title bar and no scrim', async () => {
  await render800x360({ width: 360, height: 800 });
  await scrollPastTitle();
  expect(screen.getByTestId('compact-title-bar')).toBeTruthy();
  expect(screen.queryByTestId('landscape-status-scrim')).toBeNull();
});
