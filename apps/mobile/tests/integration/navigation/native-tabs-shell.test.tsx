/**
 * iPhone shell: the native iOS tab bar (react-native-screens native tabs).
 * `react-native-screens`' Tabs host is replaced by a capturing stub (UIKit is
 * not available in Jest); everything else is the real shell and React
 * Navigation's state machine. Device behaviour (the Liquid Glass animation,
 * measured insets) is covered by the device pass in the spec.
 */
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const INSETS = { top: 24, right: 0, bottom: 8, left: 0 };
  const FRAME = { x: 0, y: 0, width: 390, height: 844 };
  const SafeAreaInsetsContext = React.createContext(INSETS);
  const SafeAreaFrameContext = React.createContext(FRAME);
  return {
    useSafeAreaInsets: () => React.useContext(SafeAreaInsetsContext),
    useSafeAreaFrame: () => FRAME,
    SafeAreaInsetsContext,
    SafeAreaFrameContext,
    SafeAreaProvider: ({ children }: { children: unknown }) =>
      React.createElement(React.Fragment, null, children),
    SafeAreaConsumer: SafeAreaInsetsContext.Consumer,
    SafeAreaView: ({ children }: { children: unknown }) =>
      React.createElement(React.Fragment, null, children),
    initialWindowMetrics: { insets: INSETS, frame: FRAME },
  };
});

// The global setup stubs react-navigation hooks; the shell needs the real ones.
jest.mock('@react-navigation/native', () => jest.requireActual('@react-navigation/native'));

const mockWin = { width: 390, height: 844 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const mockSignOut = jest.fn();
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      status: 'authenticated',
      creds: { serverUrl: 'https://books.example.com/', token: 't' },
    },
    signOut: mockSignOut,
  }),
}));
jest.mock('@/api/hooks/useMe', () => ({
  useMe: () => ({ data: { id: 1, role: 'admin', email: 'paul@example.com' } }),
}));
const mockCounts: { active: number; failed: number; failedRecent: number } | undefined = undefined;
jest.mock('@/api/hooks/useDownloadCounts', () => ({
  useDownloadCounts: () => ({ data: mockCounts, isError: false }),
}));
jest.mock('@/api/hooks/useUpdateAvailable', () => ({
  useUpdateAvailable: () => ({ available: false }),
}));
jest.mock('@/api/hooks/useLibrary', () => ({
  useLibrary: () => ({
    data: {
      rows: [{ contentType: 'manga' }, { contentType: 'manga' }, { contentType: 'ebook' }],
    },
  }),
}));
jest.mock('@/features/shell/downloadStatus', () => ({
  useShellDownloadStatus: () => ({
    state: 'idle',
    count: 0,
    speed: 0,
    title: null,
    progress: null,
    clientName: 'qBittorrent',
  }),
}));
jest.mock('@/features/reader/MiniPlayer', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  return {
    MINI_PLAYER_IOS_HEIGHT: 74,
    MiniPlayer: ({ docked }: { docked?: boolean }) => (
      <View testID={docked ? 'mini-player-docked-stub' : 'mini-player-stub'} />
    ),
    AudioPositionSaver: () => <View testID="position-saver" />,
  };
});
// The shell mounts "What's new" once for every layout; stub it with a marker
// (the real one needs a QueryClient).
jest.mock('@/features/updates/ChangelogTrigger', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  return {
    ChangelogTrigger: () => React.createElement(View, { testID: 'changelog-trigger' }),
  };
});
jest.mock('@/features/search/TabletSearchScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require('react-native');
  function SearchScreen() {
    return <Text>search-screen</Text>;
  }
  return { __esModule: true, default: SearchScreen };
});

const mockInsetsSeen: { top: number | null } = { top: null };
const mockShellSeen: { trailing: number | null } = { trailing: null };
const mockTabInset: { overlay: number | null } = { overlay: null };
jest.mock('@/navigation/HomeStack', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { Text } = require('react-native');
  const { createNativeStackNavigator } = require('@react-navigation/native-stack');
  const { useSafeAreaInsets } = require('react-native-safe-area-context');
  const { useShellInsets } = require('@/components/kit');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const S = createNativeStackNavigator();
  function Dashboard() {
    mockInsetsSeen.top = useSafeAreaInsets().top;
    mockShellSeen.trailing = useShellInsets().trailing;
    return <Text>home-dashboard</Text>;
  }
  return {
    HomeStack: () => (
      <S.Navigator initialRouteName="Dashboard" screenOptions={{ headerShown: false }}>
        <S.Screen name="Dashboard" component={Dashboard} />
        <S.Screen name="Activity">{() => <Text>activity-screen</Text>}</S.Screen>
        <S.Screen name="UserProfile">{() => <Text>profile-screen</Text>}</S.Screen>
      </S.Navigator>
    ),
  };
});
jest.mock('@/navigation/LibraryStack', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { Text } = require('react-native');
  const { createNativeStackNavigator } = require('@react-navigation/native-stack');
  const { useTabBarInset } = require('@/components/kit');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const S = createNativeStackNavigator();
  function LibraryHome() {
    mockTabInset.overlay = useTabBarInset()?.overlay ?? null;
    return <Text>library-home</Text>;
  }
  return {
    LibraryStack: () => (
      <S.Navigator initialRouteName="LibraryHome" screenOptions={{ headerShown: false }}>
        <S.Screen name="LibraryHome" component={LibraryHome} />
        <S.Screen name="Reader">{() => <Text>reader-screen</Text>}</S.Screen>
      </S.Navigator>
    ),
  };
});
jest.mock('@/navigation/DiscoverStack', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require('react-native');
  return { DiscoverStack: () => <Text>discover-home</Text> };
});
jest.mock('@/navigation/SettingsStack', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require('react-native');
  return { SettingsStack: () => <Text>settings-home</Text> };
});

import { Platform, Text } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CommonActions,
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { TabletAppShell } from '@/components/TabletAppShell';
import { useTabletNav } from '@/state/tabletNavStore';
import { useShellFabStore } from '@/state/shellFabStore';
import { useNowPlaying } from '@/state/nowPlayingStore';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useProfile } from '@/state/profileStore';
import { useNativeTabInsetStore } from '@/state/nativeTabInsetStore';
import { isIPhone } from '@/responsive/deviceKind';
import { pushHideShellTabBar, popHideShellTabBar } from '@/state/shellTabBarStore';

// Captures what the shell hands the native tab host and each native tab.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockHost: { props: Record<string, any> | null } = { props: null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockTabs: Record<string, Record<string, any>> = {};
jest.mock('react-native-screens', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const actual = jest.requireActual('react-native-screens');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    ...actual,
    Tabs: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Host: ({ children, ...props }: any) => {
        mockHost.props = props;
        return <View testID="native-tabs-host">{children}</View>;
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Screen: ({ children, ...props }: any) => {
        mockTabs[props.title ?? props.screenKey] = props;
        return <View>{children}</View>;
      },
    },
  };
});

const Root = createNativeStackNavigator();
const navRef = createNavigationContainerRef();

async function renderShell(platform: KitPlatform) {
  await render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <NavigationContainer ref={navRef}>
          <Root.Navigator screenOptions={{ headerShown: false }}>
            <Root.Screen name="App" component={TabletAppShell} />
            <Root.Screen name="Search">{() => <Text>global-search</Text>}</Root.Screen>
          </Root.Navigator>
        </NavigationContainer>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const IOS: KitPlatform = 'ios';
const PLAYING = {
  volumeId: 7,
  coverUrl: null,
  title: 'A Book',
  contentType: 'audio',
} as never;

const realVersion = Object.getOwnPropertyDescriptor(Platform, 'Version');
function setIosVersion(v: string) {
  Object.defineProperty(Platform, 'Version', { configurable: true, get: () => v });
}

beforeEach(async () => {
  setIosVersion('26.0');
  useNativeTabInsetStore.setState({ bottom: 0 });
  (isIPhone as jest.Mock).mockReturnValue(true);
  mockHost.props = null;
  for (const k of Object.keys(mockTabs)) delete mockTabs[k];
  await AsyncStorage.clear();
  useTabletNav.setState({ mode: 'compact', hydrated: false });
  useNowPlaying.setState({ current: null, playerOpen: false });
  useShellFabStore.setState({ fab: null });
  useLibraryFilter.getState().reset();
  useProfile.setState({ displayName: 'Paul', email: 'paul@example.com' } as never);
  mockTabInset.overlay = null;
});
afterEach(() => {
  (isIPhone as jest.Mock).mockReturnValue(false);
  if (realVersion) Object.defineProperty(Platform, 'Version', realVersion);
});

describe('iPhone native tab bar', () => {
  it('uses the native host with the four tabs and a search-role tab, not the drawn bar', async () => {
    await renderShell(IOS);
    expect(screen.getByTestId('native-tabs-host')).toBeTruthy();
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    expect(screen.getByText('home-dashboard')).toBeTruthy();
    expect(['Home', 'Library', 'Discover', 'Settings', 'Search']).toEqual(
      expect.arrayContaining(Object.values(mockTabs).map((p) => p.title)),
    );
    const search = mockTabs['Search']!;
    expect(search.ios.role).toBe('search');
    expect(search.preventNativeSelection).toBe(true);
    expect(mockTabs['Home']!.ios.icon).toEqual({ type: 'sfSymbol', name: 'house' });
    // The Maestro flows tap the same ids as on the drawn bar (UITabBarItem identifiers).
    expect(mockTabs['Home']!.tabBarItemTestID).toBe('tab-home');
    expect(mockTabs['Library']!.tabBarItemTestID).toBe('tab-library');
    expect(mockTabs['Discover']!.tabBarItemTestID).toBe('tab-discover');
    expect(mockTabs['Settings']!.tabBarItemTestID).toBe('tab-settings');
    expect(search.tabBarItemTestID).toBe('tab-search');
    expect(mockHost.props!.tabBarHidden).toBe(false);
    expect(mockHost.props!.ios.tabBarMinimizeBehavior).toBe('never');
  });

  it('pressing the search tab opens the global Search in the focused tab scope', async () => {
    await renderShell(IOS);
    const key = mockTabs['Search']!.screenKey;
    await act(async () => {
      mockHost.props!.onTabSelectionPrevented({
        nativeEvent: { selectedScreenKey: 'x', provenance: 1, preventedScreenKey: key },
      });
    });
    expect(await screen.findByText('global-search')).toBeTruthy();
    expect((navRef.getCurrentRoute() as { params?: unknown } | undefined)?.params).toEqual({
      scope: 'library',
    });
  });

  it('hides the bar while a screen asks and restores it afterwards', async () => {
    await renderShell(IOS);
    await act(async () => pushHideShellTabBar());
    expect(mockHost.props!.tabBarHidden).toBe(true);
    await act(async () => popHideShellTabBar());
    expect(mockHost.props!.tabBarHidden).toBe(false);
  });

  it('docks the mini player as the bottom accessory only while one is loaded', async () => {
    await renderShell(IOS);
    expect(mockHost.props!.ios.bottomAccessory).toBeUndefined();
    await act(async () => useNowPlaying.setState({ current: PLAYING, playerOpen: false }));
    const acc = mockHost.props!.ios.bottomAccessory;
    expect(acc).toEqual(expect.any(Function));
    expect(acc('regular')).toBeTruthy();
    expect(acc('inline')).toBeNull();
    await act(async () => useNowPlaying.setState({ current: null }));
    expect(mockHost.props!.ios.bottomAccessory).toBeUndefined();
  });

  it('iOS 26+: the accessory hosts the mini player, no overlay, and the saver runs', async () => {
    await renderShell(IOS);
    await act(async () => useNowPlaying.setState({ current: PLAYING, playerOpen: false }));
    expect(mockHost.props!.ios.bottomAccessory).toEqual(expect.any(Function));
    expect(screen.queryByTestId('mini-player-stub')).toBeNull();
    expect(screen.getByTestId('position-saver')).toBeTruthy();
  });

  it('below iOS 26: no accessory, the shell docks the mini player above the bar and adds its height to the inset', async () => {
    setIosVersion('18.2');
    await renderShell(IOS);
    await act(async () => useNativeTabInsetStore.setState({ bottom: 83 }));
    expect(mockTabInset.overlay).toBe(83);
    await act(async () => useNowPlaying.setState({ current: PLAYING, playerOpen: false }));
    expect(mockHost.props!.ios.bottomAccessory).toBeUndefined();
    expect(screen.getByTestId('mini-player-stub')).toBeTruthy();
    expect(screen.getByTestId('position-saver')).toBeTruthy();
    await waitFor(() => expect(mockTabInset.overlay).toBe(83 + 74));
    // Hidden bar (a screen asked): no overlay either.
    await act(async () => pushHideShellTabBar());
    expect(screen.queryByTestId('mini-player-stub')).toBeNull();
    await act(async () => popHideShellTabBar());
    // Full player open: no overlay.
    await act(async () => useNowPlaying.setState({ playerOpen: true }));
    expect(screen.queryByTestId('mini-player-stub')).toBeNull();
  });

  it('below iOS 26 the Search tab is a plain fifth tab with a magnifying glass icon', async () => {
    setIosVersion('17.5');
    await renderShell(IOS);
    expect(mockTabs['Search']!.ios.icon).toEqual({ type: 'sfSymbol', name: 'magnifyingglass' });
  });

  it('hides the bar while the Reader is focused and shows it again after', async () => {
    await renderShell(IOS);
    await act(async () => {
      navRef.dispatch(
        CommonActions.navigate('App', { screen: 'Library', params: { screen: 'Reader' } }) as never,
      );
    });
    expect(await screen.findByText('reader-screen')).toBeTruthy();
    await waitFor(() => expect(mockHost.props!.tabBarHidden).toBe(true));
    expect(mockHost.props!.ios.tabBarHiddenAnimationEnabled).toBe(false);
  });
});
