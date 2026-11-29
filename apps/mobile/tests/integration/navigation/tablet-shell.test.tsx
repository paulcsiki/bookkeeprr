/**
 * Tablet shell: chrome per platform, tab switching, sidebar / rail modes,
 * trailing items, insets, Reader full screen. The four tab stacks are stubbed
 * with the same navigator shape (Home: Dashboard + Activity, Library:
 * LibraryHome + Reader) so the test exercises the real shell and React
 * Navigation's state machine without screen data.
 */
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const INSETS = { top: 24, right: 0, bottom: 8, left: 0 };
  const FRAME = { x: 0, y: 0, width: 1180, height: 820 };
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

const mockWin = { width: 1180, height: 820 };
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
let mockCounts: { active: number; failed: number; failedRecent: number } | undefined = undefined;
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
    AudioPositionSaver: () => null,
    MiniPlayer: () => <View testID="mini-player-stub" />,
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

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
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
import { TABLET_NAV_KEY, useTabletNav } from '@/state/tabletNavStore';
import { useShellFabStore } from '@/state/shellFabStore';
import { useNowPlaying } from '@/state/nowPlayingStore';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useProfile } from '@/state/profileStore';
import { Plus } from 'lucide-react-native';
import { isTabletDevice } from '@/responsive/deviceKind';

const Root = createNativeStackNavigator();
const navRef = createNavigationContainerRef();

async function renderShell(platform: KitPlatform) {
  await render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <NavigationContainer ref={navRef}>
          <Root.Navigator screenOptions={{ headerShown: false }}>
            <Root.Screen name="App" component={TabletAppShell} />
          </Root.Navigator>
        </NavigationContainer>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
  // Let the tab-state probe and the persisted mode settle.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const resize = (width: number, height: number) => {
  mockWin.width = width;
  mockWin.height = height;
};

beforeEach(async () => {
  resize(1180, 820);
  mockCounts = undefined;
  mockSignOut.mockClear();
  await AsyncStorage.clear();
  useTabletNav.setState({ mode: 'compact', hydrated: false });
  useShellFabStore.setState({ fab: null });
  useNowPlaying.setState({ current: null, playerOpen: false });
  mockTabInset.overlay = null;
  useLibraryFilter.getState().reset();
  useProfile.setState({ displayName: 'Paul', email: 'paul@example.com' } as never);
});

describe('iPad shell', () => {
  it('starts on the floating top tab bar with Search as a tab, and no bottom bar or rail', async () => {
    await renderShell('ios');
    expect(screen.getByTestId('tablet-top-bar')).toBeTruthy();
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
    for (const k of ['home', 'library', 'discover', 'settings', 'search']) {
      expect(screen.getByTestId(`tab-${k}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('tablet-rail')).toBeNull();
    expect(screen.queryByTestId('tablet-sidebar')).toBeNull();
    expect(screen.getByText('home-dashboard')).toBeTruthy();
    expect(screen.getByTestId('tab-home').props.accessibilityState.selected).toBe(true);
  });

  it('switches tabs, including the iPad-only Search tab', async () => {
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('tab-library'));
    expect(await screen.findByText('library-home')).toBeTruthy();
    expect(screen.getByTestId('tab-library').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('tab-discover'));
    expect(await screen.findByText('discover-home')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tab-search'));
    expect(await screen.findByText('search-screen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tab-settings'));
    expect(await screen.findByText('settings-home')).toBeTruthy();
  });

  it('owns the trailing items: Activity opens the pushed Home screen', async () => {
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('tab-library'));
    await screen.findByText('library-home');
    await fireEvent.press(screen.getByTestId('shell-activity-button'));
    expect(await screen.findByText('activity-screen')).toBeTruthy();
    expect(screen.getByTestId('tab-home').props.accessibilityState.selected).toBe(true);
  });

  it('the Activity button shows the live state', async () => {
    mockCounts = { active: 3, failed: 0, failedRecent: 0 };
    await renderShell('ios');
    expect(screen.getByTestId('shell-activity-button-count')).toHaveTextContent('3');
    expect(screen.getByTestId('shell-activity-button').props.accessibilityLabel).toBe(
      'Activity, 3 downloading',
    );
  });

  it('the avatar opens the account menu; sign out asks first', async () => {
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('shell-avatar-btn'));
    expect(screen.getByTestId('account-menu')).toBeTruthy();
    expect(screen.getByText('Downloads on this iPad')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('account-profile'));
    expect(await screen.findByText('profile-screen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('shell-avatar-btn'));
    await fireEvent.press(screen.getByTestId('account-sign-out'));
    // iOS: the dialog waits for the popover's modal to go (UIKit drops a
    // modal presented while another is dismissing).
    expect(screen.queryByText('Sign out of bookkeeprr?')).toBeNull();
    expect(await screen.findByText('Sign out of bookkeeprr?', {}, { timeout: 2000 })).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('sign-out-dialog-confirm'));
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('wide: the sidebar docks beside the content, the row keeps only the trailing items', async () => {
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('sidebar-toggle'));
    expect(screen.getByTestId('tablet-sidebar')).toBeTruthy();
    expect(screen.queryByTestId('sidebar-scrim')).toBeNull();
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    expect(screen.queryByTestId('sidebar-toggle')).toBeNull();
    expect(screen.getByTestId('tablet-top-bar')).toBeTruthy();
    expect(screen.getByTestId('shell-activity-button')).toBeTruthy();
    expect(screen.getByTestId('shell-avatar-btn')).toBeTruthy();
    // The library section with real counts, and the web-style footer.
    expect(screen.getByTestId('sidebar-type-manga')).toHaveTextContent(/2$/);
    expect(screen.getByTestId('sidebar-type-ebook')).toHaveTextContent(/1$/);
    expect(screen.getByTestId('sidebar-footer')).toBeTruthy();
    expect(screen.getByText('v1.2.0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sidebar-hide'));
    expect(screen.queryByTestId('tablet-sidebar')).toBeNull();
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
  });

  it('the sidebar choice is remembered app-wide', async () => {
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('sidebar-toggle'));
    expect(await AsyncStorage.getItem(TABLET_NAV_KEY)).toBe('expanded');
    await fireEvent.press(screen.getByTestId('sidebar-hide'));
    expect(await AsyncStorage.getItem(TABLET_NAV_KEY)).toBe('compact');
  });

  it('starts on the remembered sidebar', async () => {
    await AsyncStorage.setItem(TABLET_NAV_KEY, 'expanded');
    await renderShell('ios');
    expect(await screen.findByTestId('tablet-sidebar')).toBeTruthy();
  });

  it('portrait: the sidebar overlays with a scrim and closes after a pick', async () => {
    resize(820, 1180);
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('sidebar-toggle'));
    expect(screen.getByTestId('sidebar-scrim')).toBeTruthy();
    // The tab bar stays reachable behind the scrim in portrait.
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sidebar-library'));
    expect(await screen.findByText('library-home')).toBeTruthy();
    expect(screen.queryByTestId('tablet-sidebar')).toBeNull();
    await fireEvent.press(screen.getByTestId('sidebar-toggle'));
    await fireEvent.press(screen.getByTestId('sidebar-scrim'));
    expect(screen.queryByTestId('tablet-sidebar')).toBeNull();
  });

  it('a content type in the sidebar filters the Library by it', async () => {
    resize(820, 1180);
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('sidebar-toggle'));
    await fireEvent.press(screen.getByTestId('sidebar-type-ebook'));
    expect(useLibraryFilter.getState().contentTypes).toEqual(['ebook']);
    expect(await screen.findByText('library-home')).toBeTruthy();
    expect(screen.queryByTestId('tablet-sidebar')).toBeNull();
  });

  it('kit screens do not pad the status bar twice: the content region zeroes the top inset', async () => {
    await renderShell('ios');
    expect(mockInsetsSeen.top).toBe(0);
    expect(mockShellSeen.trailing).toBe(0);
  });

  it('the Reader hides every chrome piece and gets the real insets back', async () => {
    await renderShell('ios');
    await fireEvent.press(screen.getByTestId('tab-library'));
    await screen.findByText('library-home');
    await act(async () => {
      navRef.dispatch(
        CommonActions.navigate('App', {
          screen: 'Library',
          params: { screen: 'Reader' },
        }) as never,
      );
    });
    expect(await screen.findByText('reader-screen')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('tablet-top-bar')).toBeNull());
    expect(screen.queryByTestId('tab-bar')).toBeNull();
  });
});

// The mocked window size is read on render: nudge a store the shell watches.
let pokes = 0;
const poke = () =>
  act(async () => {
    pokes += 1;
    useLibraryFilter.getState().setContentTypes(pokes % 2 ? ['manga'] : ['comic']);
  });

const PLAYING = {
  volumeId: 7,
  coverUrl: null,
  title: 'A Book',
  contentType: 'audio',
} as never;

const openReader = () =>
  act(async () => {
    navRef.dispatch(
      CommonActions.navigate('App', { screen: 'Library', params: { screen: 'Reader' } }) as never,
    );
  });

describe.each(['ios', 'android'] as const)(
  '%s tablet: persisted nav mode and mini player',
  (platform) => {
    const scrim = platform === 'ios' ? 'sidebar-scrim' : 'rail-scrim';
    const panel = platform === 'ios' ? 'tablet-sidebar' : 'sidebar-footer';

    it('a saved expanded mode does not come back as an overlay in portrait', async () => {
      await AsyncStorage.setItem(TABLET_NAV_KEY, 'expanded');
      resize(820, 1180);
      await renderShell(platform);
      expect(screen.queryByTestId(scrim)).toBeNull();
      expect(screen.queryByTestId(panel)).toBeNull();
      // The saved preference is untouched, and an explicit tap still opens it.
      expect(useTabletNav.getState().mode).toBe('expanded');
      await fireEvent.press(
        screen.getByTestId(platform === 'ios' ? 'sidebar-toggle' : 'rail-toggle'),
      );
      expect(screen.getByTestId(scrim)).toBeTruthy();
      await fireEvent.press(screen.getByTestId(scrim));
      expect(screen.queryByTestId(scrim)).toBeNull();
      expect(useTabletNav.getState().mode).toBe('expanded');
    });

    it('rotating a docked expanded nav to portrait drops the overlay; landscape docks it again', async () => {
      await AsyncStorage.setItem(TABLET_NAV_KEY, 'expanded');
      await renderShell(platform);
      expect(screen.getByTestId(panel)).toBeTruthy();
      resize(820, 1180);
      await poke();
      expect(screen.queryByTestId(scrim)).toBeNull();
      resize(1180, 820);
      await poke();
      expect(screen.getByTestId(panel)).toBeTruthy();
    });

    it('an open overlay does not survive rotating to a wide window', async () => {
      resize(820, 1180);
      await renderShell(platform);
      await fireEvent.press(
        screen.getByTestId(platform === 'ios' ? 'sidebar-toggle' : 'rail-toggle'),
      );
      expect(screen.getByTestId(scrim)).toBeTruthy();
      resize(1180, 820);
      await poke();
      resize(820, 1180);
      await poke();
      expect(screen.queryByTestId(scrim)).toBeNull();
    });

    it('tapping a footer card or the Add series button closes the overlay', async () => {
      resize(820, 1180);
      await renderShell(platform);
      const toggle = platform === 'ios' ? 'sidebar-toggle' : 'rail-toggle';
      const onFab = jest.fn();
      await act(async () => {
        useShellFabStore.setState({ fab: { icon: Plus, label: 'Add series', onPress: onFab } });
      });
      // The download status card opens Activity underneath: the overlay goes.
      await fireEvent.press(screen.getByTestId(toggle));
      expect(screen.getByTestId(scrim)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('sidebar-downloads'));
      expect(await screen.findByText('activity-screen')).toBeTruthy();
      expect(screen.queryByTestId(scrim)).toBeNull();
      if (platform === 'android') {
        await fireEvent.press(screen.getByTestId(toggle));
        expect(screen.getByTestId(scrim)).toBeTruthy();
        await fireEvent.press(screen.getByTestId('rail-fab'));
        expect(onFab).toHaveBeenCalled();
        expect(screen.queryByTestId(scrim)).toBeNull();
      }
    });

    it('the mini player reserves room under the pages, and is hidden in the Reader', async () => {
      await renderShell(platform);
      await fireEvent.press(screen.getByTestId('tab-library'));
      await screen.findByText('library-home');
      expect(screen.queryByTestId('mini-player-stub')).toBeNull();
      expect(mockTabInset.overlay).toBeNull();

      await act(async () => {
        useNowPlaying.setState({ current: PLAYING, playerOpen: false });
      });
      expect(screen.getByTestId('mini-player-stub')).toBeTruthy();
      // Safe-area bottom is 8: iPad floats at max(8, 24), Android docks at 8.
      expect(mockTabInset.overlay).toBe((platform === 'ios' ? 24 : 8) + 74);

      await openReader();
      expect(await screen.findByText('reader-screen')).toBeTruthy();
      await waitFor(() => expect(screen.queryByTestId('mini-player-stub')).toBeNull());
    });

    it('the mini player gives way to the full player', async () => {
      await renderShell(platform);
      await act(async () => {
        useNowPlaying.setState({ current: PLAYING, playerOpen: true });
      });
      expect(screen.queryByTestId('mini-player-stub')).toBeNull();
    });
  },
);

describe('Android tablet shell', () => {
  it('starts on the collapsed rail: menu, four destinations, no Search entry, no bottom bar', async () => {
    await renderShell('android');
    expect(screen.getByTestId('tablet-rail')).toBeTruthy();
    expect(screen.getByTestId('rail-toggle').props.accessibilityLabel).toBe('Expand navigation');
    for (const k of ['home', 'library', 'discover', 'settings']) {
      expect(screen.getByTestId(`tab-${k}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('tab-search')).toBeNull();
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    expect(screen.queryByTestId('rail-type-manga')).toBeNull();
    expect(screen.queryByTestId('sidebar-footer')).toBeNull();
  });

  it('switches tabs from the rail', async () => {
    await renderShell('android');
    await fireEvent.press(screen.getByTestId('tab-library'));
    expect(await screen.findByText('library-home')).toBeTruthy();
    expect(screen.getByTestId('tab-library').props.accessibilityState.selected).toBe(true);
  });

  it('Activity and the avatar float top-trailing; pages are told to leave room', async () => {
    await renderShell('android');
    expect(screen.getByTestId('shell-trailing')).toBeTruthy();
    expect(screen.getByTestId('shell-activity-button')).toBeTruthy();
    expect(mockShellSeen.trailing).toBe(112);
    await fireEvent.press(screen.getByTestId('shell-avatar-btn'));
    expect(screen.getByText('Downloads on this tablet')).toBeTruthy();
  });

  it('the menu expands the rail in place (wide): labels, Library section, footer', async () => {
    await renderShell('android');
    await fireEvent.press(screen.getByTestId('rail-toggle'));
    expect(screen.getByTestId('rail-toggle').props.accessibilityLabel).toBe('Collapse navigation');
    expect(screen.queryByTestId('rail-scrim')).toBeNull();
    expect(screen.getByTestId('rail-type-manga')).toHaveTextContent(/2$/);
    expect(screen.getByTestId('sidebar-footer')).toBeTruthy();
    expect(await AsyncStorage.getItem(TABLET_NAV_KEY)).toBe('expanded');
    await fireEvent.press(screen.getByTestId('rail-toggle'));
    expect(screen.queryByTestId('sidebar-footer')).toBeNull();
  });

  it('narrow: the expanded rail overlays with a scrim; pick, scrim and Back close it', async () => {
    resize(820, 1180);
    await renderShell('android');
    await fireEvent.press(screen.getByTestId('rail-toggle'));
    expect(screen.getByTestId('rail-scrim')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tab-library'));
    expect(await screen.findByText('library-home')).toBeTruthy();
    expect(screen.queryByTestId('rail-scrim')).toBeNull();

    await fireEvent.press(screen.getByTestId('rail-toggle'));
    await fireEvent.press(screen.getByTestId('rail-scrim'));
    expect(screen.queryByTestId('rail-scrim')).toBeNull();

    const spy = jest.spyOn(BackHandler, 'addEventListener');
    await fireEvent.press(screen.getByTestId('rail-toggle'));
    const handler = spy.mock.calls.at(-1)?.[1] as () => boolean;
    await act(async () => {
      expect(handler()).toBe(true);
    });
    expect(screen.queryByTestId('rail-scrim')).toBeNull();
    spy.mockRestore();
  });

  it('carries a FAB registered by a screen', async () => {
    const onPress = jest.fn();
    await renderShell('android');
    expect(screen.queryByTestId('rail-fab')).toBeNull();
    await act(async () => {
      useShellFabStore.setState({ fab: { icon: Plus, label: 'Add series', onPress } });
    });
    await fireEvent.press(screen.getByTestId('rail-fab'));
    expect(onPress).toHaveBeenCalled();
    expect(screen.queryByText('Add series')).toBeNull();
    await fireEvent.press(screen.getByTestId('rail-toggle'));
    expect(screen.getByText('Add series')).toBeTruthy();
  });

  it('the Reader hides the rail and the trailing items', async () => {
    await renderShell('android');
    await fireEvent.press(screen.getByTestId('tab-library'));
    await screen.findByText('library-home');
    await act(async () => {
      navRef.dispatch(
        CommonActions.navigate('App', {
          screen: 'Library',
          params: { screen: 'Reader' },
        }) as never,
      );
    });
    expect(await screen.findByText('reader-screen')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('tablet-rail')).toBeNull());
    expect(screen.queryByTestId('shell-trailing')).toBeNull();
  });
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
