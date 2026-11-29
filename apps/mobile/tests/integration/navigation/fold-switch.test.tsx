/**
 * Fold / unfold: the layout class flips between `phone` (390 wide cover screen)
 * and `foldable-unfolded` (inner screen) while the app is running. The shell
 * must keep every mounted screen: same instance, local state, pushed route,
 * focused tab and an open sheet survive both directions. The tab stacks are
 * stubbed with the same navigator shape as the real ones.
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

const mockWin = { width: 390, height: 844 };
// A subscribable stand-in for the window size: resizing re-renders every consumer
// the way the OS does on a fold, without re-rendering the tree from the top.
const mockWinListeners = new Set<() => void>();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect, useReducer } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    __esModule: true,
    default: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        mockWinListeners.add(force as () => void);
        return () => {
          mockWinListeners.delete(force as () => void);
        };
      }, []);
      return { ...mockWin };
    },
  };
});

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
jest.mock('@/api/hooks/useDownloadCounts', () => ({
  useDownloadCounts: () => ({ data: undefined, isError: false }),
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
jest.mock('@/features/reader/MiniPlayer', () => ({
  MiniPlayer: () => null,
  AudioPositionSaver: () => null,
}));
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

const mockMounts = { home: 0, homeUnmounts: 0, library: 0, reader: 0 };
jest.mock('@/navigation/HomeStack', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect, useState } = require('react');
  const { Pressable, Text, TextInput } = require('react-native');
  const { createNativeStackNavigator } = require('@react-navigation/native-stack');
  const { AdaptiveSheet } = require('@/components/kit');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const S = createNativeStackNavigator();
  function Dashboard() {
    const [count, setCount] = useState(0);
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState('');
    useEffect(() => {
      mockMounts.home += 1;
      return () => {
        mockMounts.homeUnmounts += 1;
      };
    }, []);
    return (
      <>
        <Text testID="home-count">{`count-${count}`}</Text>
        <Pressable testID="home-bump" onPress={() => setCount((c: number) => c + 1)} />
        <Pressable testID="home-open-sheet" onPress={() => setOpen(true)} />
        <TextInput testID="home-draft" value={draft} onChangeText={setDraft} />
        <AdaptiveSheet
          open={open}
          onClose={() => setOpen(false)}
          label="Test sheet"
          title="Test sheet"
        >
          <Text>sheet-body</Text>
        </AdaptiveSheet>
      </>
    );
  }
  return {
    HomeStack: () => (
      <S.Navigator initialRouteName="Dashboard" screenOptions={{ headerShown: false }}>
        <S.Screen name="Dashboard" component={Dashboard} />
        <S.Screen name="Activity">{() => <Text>activity-screen</Text>}</S.Screen>
      </S.Navigator>
    ),
  };
});
jest.mock('@/navigation/LibraryStack', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect } = require('react');
  const { Pressable, Text } = require('react-native');
  const { createNativeStackNavigator } = require('@react-navigation/native-stack');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const S = createNativeStackNavigator();
  function LibraryHome({ navigation }: { navigation: { navigate: (n: string) => void } }) {
    useEffect(() => {
      mockMounts.library += 1;
    }, []);
    return (
      <>
        <Text>library-home</Text>
        <Pressable testID="library-open-reader" onPress={() => navigation.navigate('Reader')} />
      </>
    );
  }
  function Reader() {
    useEffect(() => {
      mockMounts.reader += 1;
    }, []);
    return <Text>reader-screen</Text>;
  }
  return {
    LibraryStack: () => (
      <S.Navigator initialRouteName="LibraryHome" screenOptions={{ headerShown: false }}>
        <S.Screen name="LibraryHome" component={LibraryHome} />
        <S.Screen name="Reader" component={Reader} />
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

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { AppShell } from '@/components/TabletAppShell';
import { useTabletNav } from '@/state/tabletNavStore';
import { useShellFabStore } from '@/state/shellFabStore';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useProfile } from '@/state/profileStore';

const Root = createNativeStackNavigator();

const COVER = { width: 390, height: 844 };
const INNER = { width: 832, height: 880 };

function Tree({ platform }: { platform: KitPlatform }) {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <NavigationContainer>
          <Root.Navigator screenOptions={{ headerShown: false }}>
            <Root.Screen name="App" component={AppShell} />
          </Root.Navigator>
        </NavigationContainer>
      </KitPlatformProvider>
    </ThemeProvider>
  );
}

async function renderShell(platform: KitPlatform) {
  await render(<Tree platform={platform} />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

/** Folds / unfolds: the OS resizes the window and every `useWindowDimensions` consumer re-renders. */
async function resizeTo(size: { width: number; height: number }) {
  mockWin.width = size.width;
  mockWin.height = size.height;
  await act(async () => {
    mockWinListeners.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(async () => {
  mockWin.width = COVER.width;
  mockWin.height = COVER.height;
  mockMounts.home = 0;
  mockMounts.homeUnmounts = 0;
  mockMounts.library = 0;
  mockMounts.reader = 0;
  await AsyncStorage.clear();
  useTabletNav.setState({ mode: 'compact', hydrated: false });
  useShellFabStore.setState({ fab: null });
  useLibraryFilter.getState().reset();
  useProfile.setState({ displayName: 'Paul', email: 'paul@example.com' } as never);
});

describe.each<KitPlatform>(['ios', 'android'])('fold and unfold on %s', (platform) => {
  it('swaps the chrome with the window: bottom tab bar on the cover screen, tablet chrome inside', async () => {
    await renderShell(platform);
    const tabletChrome = platform === 'ios' ? 'tablet-top-bar' : 'tablet-rail';
    expect(screen.queryByTestId('tablet-shell')).toBeNull();
    expect(screen.queryByTestId(tabletChrome)).toBeNull();
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
    await resizeTo(INNER);
    expect(screen.getByTestId('tablet-shell')).toBeTruthy();
    expect(screen.getByTestId(tabletChrome)).toBeTruthy();
    await resizeTo(COVER);
    expect(screen.queryByTestId('tablet-shell')).toBeNull();
    expect(screen.queryByTestId(tabletChrome)).toBeNull();
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
  });

  it('mounts "What\'s new" once at the shell, on the cover screen (Home tab) and unfolded', async () => {
    await renderShell(platform);
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
    expect(screen.getAllByTestId('changelog-trigger')).toHaveLength(1);
    await resizeTo(INNER);
    expect(screen.getAllByTestId('changelog-trigger')).toHaveLength(1);
  });

  it('keeps the same screen instance, its local state and an open sheet across fold -> unfold -> fold', async () => {
    await renderShell(platform);
    await fireEvent.press(screen.getByTestId('home-bump'));
    await fireEvent.press(screen.getByTestId('home-bump'));
    await fireEvent.changeText(screen.getByTestId('home-draft'), 'half typed');
    await fireEvent.press(screen.getByTestId('home-open-sheet'));
    expect(await screen.findByText('sheet-body')).toBeTruthy();
    expect(mockMounts.home).toBe(1);

    await resizeTo(INNER);
    expect(screen.getByTestId('home-count')).toHaveTextContent('count-2');
    expect(screen.getByTestId('home-draft').props.value).toBe('half typed');
    // The sheet stays open (its tablet form), the screen below was not remounted.
    expect(screen.getByText('sheet-body')).toBeTruthy();
    expect(mockMounts.home).toBe(1);
    expect(mockMounts.homeUnmounts).toBe(0);

    await resizeTo(COVER);
    expect(screen.getByTestId('home-count')).toHaveTextContent('count-2');
    expect(screen.getByTestId('home-draft').props.value).toBe('half typed');
    expect(screen.getByText('sheet-body')).toBeTruthy();
    expect(mockMounts.home).toBe(1);
    expect(mockMounts.homeUnmounts).toBe(0);
  });

  it('keeps the focused tab and a pushed route (and does not remount them)', async () => {
    await renderShell(platform);
    await fireEvent.press(screen.getByTestId('tab-library'));
    await screen.findByText('library-home');
    await fireEvent.press(screen.getByTestId('library-open-reader'));
    expect(await screen.findByText('reader-screen')).toBeTruthy();
    expect(mockMounts.library).toBe(1);
    expect(mockMounts.reader).toBe(1);

    await resizeTo(INNER);
    expect(screen.getByText('reader-screen')).toBeTruthy();
    expect(mockMounts.library).toBe(1);
    expect(mockMounts.reader).toBe(1);

    await resizeTo(COVER);
    expect(screen.getByText('reader-screen')).toBeTruthy();
    expect(mockMounts.library).toBe(1);
    expect(mockMounts.reader).toBe(1);
  });

  it('keeps the focused tab selected in the new chrome', async () => {
    await renderShell(platform);
    await fireEvent.press(screen.getByTestId('tab-discover'));
    await screen.findByText('discover-home');
    await resizeTo(INNER);
    expect(screen.getByText('discover-home')).toBeTruthy();
    expect(screen.getByTestId('tab-discover').props.accessibilityState.selected).toBe(true);
    await resizeTo(COVER);
    expect(screen.getByTestId('tab-discover').props.accessibilityState.selected).toBe(true);
  });
});
