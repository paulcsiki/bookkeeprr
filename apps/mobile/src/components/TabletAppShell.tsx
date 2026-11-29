import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Linking, Pressable, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { useNavigationState, type NavigationProp } from '@react-navigation/native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { FoldTransition } from '@/responsive/FoldTransition';
import { useLayout } from '@/responsive/useLayout';
import { useAuth } from '@/auth/AuthContext';
import { useUpdateAvailable } from '@/api/hooks/useUpdateAvailable';
import { AppConfig } from '@/lib/appConfig';
import { useTabletNav } from '@/state/tabletNavStore';
import { useShellFabStore } from '@/state/shellFabStore';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useNowPlaying } from '@/state/nowPlayingStore';
import { useShellDownloadStatus } from '@/features/shell/downloadStatus';
import {
  AudioPositionSaver,
  MINI_PLAYER_IOS_HEIGHT,
  MiniPlayer,
} from '@/features/reader/MiniPlayer';
import TabletSearchScreen from '@/features/search/TabletSearchScreen';
import { PhoneTabBar, usePhoneTabInset } from '@/navigation/AppTabs';
import {
  SEARCH_TAB_ROUTE,
  nativeAccessorySupported,
  nativeTabScreenOptions,
  openGlobalSearchFromTab,
  sfIcon,
  useNativeMiniOverlay,
  useNativeShellTabs,
  withNativeTabScene,
} from '@/navigation/nativeTabs';
import { useShellTabBarStore } from '@/state/shellTabBarStore';
import { useNativeTabInsetStore } from '@/state/nativeTabInsetStore';
import { HomeStack } from '@/navigation/HomeStack';
import { LibraryStack } from '@/navigation/LibraryStack';
import { DiscoverStack } from '@/navigation/DiscoverStack';
import { SettingsStack } from '@/navigation/SettingsStack';
import {
  isReaderFocused,
  makeTabNavigate,
  activeKey,
  KEY_TO_ROUTE,
  type TabletNavKey,
} from '@/navigation/tabletNav';
import {
  openHomeScreen,
  openLibraryRoot,
  openReaderInLibrary,
  openSettingsScreen,
} from '@/navigation/openSeriesInLibrary';
import type { AppTabsParamList, TabletTabsParamList } from '@/navigation/types';
import type { FocusPathState } from '@/navigation/focus';
import type { ContentType } from '@/api/schemas';
import {
  SHELL_TRAILING_ANDROID,
  ShellInsetsProvider,
  TabBarInsetProvider,
  useKitPlatform,
} from '@/components/kit';
import { SidebarFooter } from '@/components/kit/tablet/SidebarFooter';
import { TabletTopBar } from '@/components/tablet/TabletTopBar';
import { SIDEBAR_WIDTH, TabletSidebar } from '@/components/tablet/TabletSidebar';
import { RAIL_WIDTH, RAIL_EXPANDED_WIDTH, TabletRail } from '@/components/tablet/TabletRail';
import { ShellTrailing } from '@/components/tablet/ShellTrailing';
import { ChangelogTrigger } from '@/features/updates/ChangelogTrigger';

export { isReaderFocused, KEY_TO_ROUTE, makeTabNavigate };

const Tab = createBottomTabNavigator<TabletTabsParamList>();

// iPhone: the native tab bar (react-native-screens native tabs). Each tab's
// root is wrapped once, here, so its component identity is stable.
const NativeTab = createNativeBottomTabNavigator<TabletTabsParamList>();
const NativeHomeStack = withNativeTabScene(HomeStack);
const NativeLibraryStack = withNativeTabScene(LibraryStack);
const NativeDiscoverStack = withNativeTabScene(DiscoverStack);
const NativeSettingsStack = withNativeTabScene(SettingsStack);
/** The search-role tab never shows a screen of its own (its press opens Search). */
function SearchTabPlaceholder() {
  return null;
}

interface TabProps {
  state: BottomTabBarProps['state'];
  navigation: BottomTabBarProps['navigation'];
}

/** Renders nothing; hands the tab navigator's state and navigation to the shell chrome. */
function TabBarProbe({
  state,
  navigation,
  onProps,
}: TabProps & { onProps: (p: TabProps) => void }) {
  useEffect(() => {
    onProps({ state, navigation });
  }, [state, navigation, onProps]);
  return null;
}

/** The shell's footer card (download status + version); polls only while it is on screen. */
function ShellFooter({
  tabs,
  serverUrl,
  onNavigated,
}: {
  tabs: NavigationProp<AppTabsParamList> | undefined;
  serverUrl: string;
  /** Called after a card navigates (an overlay sidebar / rail closes). */
  onNavigated?: () => void;
}) {
  const update = useUpdateAvailable();
  const dl = useShellDownloadStatus();
  return (
    <SidebarFooter
      status={dl}
      version={AppConfig.version}
      commit={AppConfig.gitSha}
      updateAvailable={update.available}
      onOpenActivity={() => {
        if (tabs) openHomeScreen(tabs, 'Activity');
        onNavigated?.();
      }}
      onOpenClients={() => {
        if (tabs) openSettingsScreen(tabs, 'QBittorrent');
        onNavigated?.();
      }}
      onOpenApiReference={() => {
        if (serverUrl) void Linking.openURL(`${serverUrl.replace(/\/$/, '')}/docs/api`);
      }}
    />
  );
}

/**
 * The app shell (ONE component for every layout class, so folding never
 * remounts a screen): the same navigators and the same element path for every layout class, so folding
 * or unfolding (the class flips between `phone` and `foldable-unfolded`) never
 * remounts a screen. Only the chrome around the navigator changes.
 *
 * phone: the bottom tab bar (`PhoneTabBar`, drawn by the navigator itself).
 * tablet / foldable-unfolded: the chrome below, drawn here from the tab state.
 *
 * iPad: a top row in flow above the content (sidebar toggle, glass tab bar with
 *   Search as a tab, Activity + avatar), or the glass sidebar (docked beside the
 *   content from 900 wide, an overlay with a scrim below). `Search` is a tab.
 * Android: a collapsed 96dp rail (menu, optional FAB, destinations) that expands
 *   to a 256dp rail with the Library section and the footer (pushes the content
 *   from 900 wide, overlays below); Activity + avatar float top-trailing and
 *   pages keep `useShellInsets().trailing` free. No Search tab: pages carry a
 *   docked search bar.
 * Both: the choice (compact / expanded) is remembered app-wide; no bottom tab
 * bar; the Reader hides all chrome; the audiobook mini player floats at the
 * bottom of the content.
 *
 * Tree rule: the navigator sits at the same child path in every class (chrome
 * slots around it are `null` when unused). Do not wrap it conditionally.
 */
export function TabletAppShell() {
  const layout = useLayout();
  const phone = !layout.isTablet;
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const ios = useKitPlatform() === 'ios';
  const { state: auth } = useAuth();
  const fab = useShellFabStore((s) => s.fab);
  const mode = useTabletNav((s) => s.mode);
  const hydrate = useTabletNav((s) => s.hydrate);
  const setMode = useTabletNav((s) => s.setMode);
  const filterTypes = useLibraryFilter((s) => s.contentTypes);
  const miniVisible = useNowPlaying((s) => s.current !== null && !s.playerOpen);
  const phoneInset = usePhoneTabInset();
  const nativeTabs = useNativeShellTabs();
  const nativeMiniOverlay = useNativeMiniOverlay();
  const nativeBottom = useNativeTabInsetStore((s) => s.bottom);
  const barRequestedHidden = useShellTabBarStore((s) => s.hidden);
  const [tabProps, setTabProps] = useState<TabProps | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // The Reader is full screen: no rail, row, sidebar or trailing items (and the
  // content keeps the real safe-area insets for its own chrome).
  const readerFocused = useNavigationState((s) => isReaderFocused(s as FocusPathState));
  // `mode` is the saved docking preference (wide windows only). The overlay
  // sidebar / rail of a narrow window is transient: it opens only from an
  // explicit tap and never comes back from the saved mode on rotation or launch.
  const expanded = mode === 'expanded';
  const docked = !phone && expanded && layout.wide && !readerFocused;
  const [overlayOpen, setOverlayOpen] = useState(false);
  const overlay = !phone && !layout.wide && overlayOpen && !readerFocused;
  const closeOverlay = useCallback(() => setOverlayOpen(false), []);
  // Any class or width change that docks (or removes) the nav drops a stale overlay.
  useEffect(() => {
    if (layout.wide || phone) setOverlayOpen(false);
  }, [layout.wide, phone]);
  const openNav = () => (layout.wide ? setMode('expanded') : setOverlayOpen(true));

  // Android: Back closes an open overlay rail / sidebar before leaving the app.
  useEffect(() => {
    if (!overlay) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeOverlay();
      return true;
    });
    return () => sub.remove();
  }, [overlay, closeOverlay]);

  const navigate = tabProps
    ? makeTabNavigate(tabProps.state, tabProps.navigation)
    : () => undefined;
  const active = activeKey(tabProps?.state ?? null);
  const tabs = tabProps?.navigation as unknown as NavigationProp<AppTabsParamList> | undefined;
  const serverUrl = auth.status === 'authenticated' ? auth.creds.serverUrl : '';

  // The audiobook mini player is the native bottom accessory on iOS 26+ (phone
  // class only; tablets and unfolded foldables float it themselves). Below iOS 26
  // the system has no accessory, so the shell draws the player above the bar
  // (`nativeMiniOverlay`). The system renders the accessory content once per
  // placement; only the regular one is used (the bar never minimises). The
  // listening position is saved by `AudioPositionSaver`, not by either chrome.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const accessory = useMemo(
    () =>
      nativeTabs && phone && miniVisible && nativeAccessorySupported()
        ? ({ placement }: { placement: 'regular' | 'inline' }) =>
            placement === 'regular' ? (
              <MiniPlayer
                docked
                onOpen={(np) => {
                  const nav = tabsRef.current;
                  if (!nav) return;
                  openReaderInLibrary(nav, {
                    ...(np.volumeId !== null ? { volumeId: String(np.volumeId) } : {}),
                    coverUrl: np.coverUrl,
                    title: np.title,
                    contentType: np.contentType,
                  });
                }}
              />
            ) : null
        : undefined,
    [nativeTabs, phone, miniVisible],
  );
  const nativeOptions = nativeTabScreenOptions({
    t,
    hidden: !phone || barRequestedHidden || readerFocused,
    animateVisibility: phone && !readerFocused,
    accessory,
  });

  const go = (key: TabletNavKey) => {
    navigate(key);
    if (overlay) closeOverlay();
  };
  const onType = (type: ContentType) => {
    const f = useLibraryFilter.getState();
    f.clearFilters();
    f.setContentTypes([type]);
    if (tabs) openLibraryRoot(tabs);
    if (overlay) closeOverlay();
  };
  const activeType: ContentType | null =
    active === 'library' && filterTypes.length === 1 ? (filterTypes[0] ?? null) : null;

  const footer = (
    <ShellFooter
      tabs={tabs}
      serverUrl={serverUrl}
      onNavigated={() => {
        if (overlay) closeOverlay();
      }}
    />
  );
  const trailing = <ShellTrailing navigation={tabProps?.navigation ?? null} />;

  // The probe always renders (it feeds the tablet chrome the tab state, and is
  // already mounted when a fold switches to it); the phone bar only on phones.
  const navigator = (
    <Tab.Navigator
      screenOptions={{ headerShown: false }}
      tabBar={(props) => (
        <>
          <TabBarProbe {...props} onProps={setTabProps} />
          {phone ? <PhoneTabBar {...props} /> : null}
        </>
      )}
    >
      <Tab.Screen name="Home" component={HomeStack} />
      <Tab.Screen name="Library" component={LibraryStack} />
      <Tab.Screen name="Discover" component={DiscoverStack} />
      {ios && !phone ? <Tab.Screen name="Search" component={TabletSearchScreen} /> : null}
      <Tab.Screen name="Settings" component={SettingsStack} />
    </Tab.Navigator>
  );

  const nativeNavigator = (
    <NativeTab.Navigator
      screenOptions={nativeOptions}
      layout={({ state, navigation, children }) => (
        <>
          <TabBarProbe
            state={state as unknown as TabProps['state']}
            navigation={navigation as unknown as TabProps['navigation']}
            onProps={setTabProps}
          />
          {children}
        </>
      )}
    >
      <NativeTab.Screen
        name="Home"
        component={NativeHomeStack}
        options={{ tabBarIcon: sfIcon('house'), tabBarButtonTestID: 'tab-home' }}
      />
      <NativeTab.Screen
        name="Library"
        component={NativeLibraryStack}
        options={{ tabBarIcon: sfIcon('books.vertical'), tabBarButtonTestID: 'tab-library' }}
      />
      <NativeTab.Screen
        name="Discover"
        component={NativeDiscoverStack}
        options={{ tabBarIcon: sfIcon('safari'), tabBarButtonTestID: 'tab-discover' }}
      />
      {!phone ? <NativeTab.Screen name="Search" component={TabletSearchScreen} /> : null}
      <NativeTab.Screen
        name="Settings"
        component={NativeSettingsStack}
        options={{ tabBarIcon: sfIcon('gearshape'), tabBarButtonTestID: 'tab-settings' }}
      />
      <NativeTab.Screen
        name={SEARCH_TAB_ROUTE}
        component={SearchTabPlaceholder}
        options={{
          tabBarRole: 'search',
          tabBarLabel: 'Search',
          // The search role supplies its own icon on iOS 26; below that the role is
          // ignored and this is a plain fifth tab, which needs an icon.
          tabBarIcon: sfIcon('magnifyingglass', false),
          tabBarSelectionEnabled: false,
          tabBarButtonTestID: 'tab-search',
        }}
        listeners={({ navigation }) => ({ tabPress: () => openGlobalSearchFromTab(navigation) })}
      />
    </NativeTab.Navigator>
  );

  // Phone: the real insets. iPad: the row is in flow above the content, so the
  // content region stops treating the status bar as its own top edge (kit
  // screens would pad twice). Android: the rail owns the leading edge.
  const contentInsets =
    phone || readerFocused
      ? insets
      : ios
        ? { ...insets, top: 0, ...(docked ? { left: 0 } : null) }
        : { ...insets, left: 0 };

  // The mini player floats over the content on tablets, so it takes room from
  // the pages (scroll padding, fixed layouts, the Settings save bar) and is
  // hidden in the Reader, which is full screen.
  const miniShown = !phone && miniVisible && !readerFocused;
  const miniBottom = ios ? Math.max(insets.bottom, 24) : insets.bottom;
  const mini = miniShown ? (
    <View
      pointerEvents="box-none"
      style={
        ios
          ? // iPad: a centred glass capsule floating over the content.
            {
              position: 'absolute',
              left: 24,
              right: 24,
              bottom: miniBottom,
              alignItems: 'center',
            }
          : // Android: a docked bar across the bottom edge.
            { position: 'absolute', left: 0, right: 0, bottom: miniBottom }
      }
    >
      <MiniPlayer
        onOpen={(np) =>
          tabs &&
          openReaderInLibrary(tabs, {
            ...(np.volumeId !== null ? { volumeId: String(np.volumeId) } : {}),
            coverUrl: np.coverUrl,
            title: np.title,
            contentType: np.contentType,
          })
        }
      />
    </View>
  ) : null;

  // iPhone below iOS 26: the player docks above the native bar (no system accessory).
  const miniOverlay =
    nativeMiniOverlay && phone && !readerFocused && !barRequestedHidden ? (
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', left: 0, right: 0, bottom: Math.max(nativeBottom, 0) }}
      >
        <MiniPlayer
          onOpen={(np) =>
            tabs &&
            openReaderInLibrary(tabs, {
              ...(np.volumeId !== null ? { volumeId: String(np.volumeId) } : {}),
              coverUrl: np.coverUrl,
              title: np.title,
              contentType: np.contentType,
            })
          }
        />
      </View>
    ) : null;

  const sidebar = ios ? (
    <TabletSidebar
      topInset={insets.top}
      active={active}
      onNav={go}
      onHide={() => (overlay ? closeOverlay() : setMode('compact'))}
      activeType={activeType}
      onType={onType}
      footer={footer}
    />
  ) : null;
  const railProps = {
    active,
    expanded: docked,
    onToggle: () => (docked ? setMode('compact') : openNav()),
    onNav: go,
    fab: fab
      ? {
          ...fab,
          onPress: () => {
            fab.onPress();
            if (overlay) closeOverlay();
          },
        }
      : null,
    activeType,
    onType,
    footer,
  };
  // Android: the rail occupies its own column; expanded + narrow overlays it.
  const railSlot = docked ? RAIL_EXPANDED_WIDTH : RAIL_WIDTH;

  // Slot 0: what sits left of the content.
  let leading: ReactNode = null;
  if (!phone && ios && docked) {
    leading = (
      <View style={{ width: SIDEBAR_WIDTH, paddingBottom: Math.max(insets.bottom, 8) }}>
        {sidebar}
      </View>
    );
  } else if (!phone && !ios && !readerFocused) {
    leading = (
      <View style={{ width: railSlot }}>{overlay ? null : <TabletRail {...railProps} />}</View>
    );
  }

  // The iPad row above the content.
  const topBar =
    !phone && ios && !readerFocused ? (
      <TabletTopBar
        active={active}
        onNav={go}
        nav={!docked}
        onToggleSidebar={openNav}
        trailing={trailing}
      />
    ) : null;

  // Android: Activity + avatar float over the top-trailing corner.
  const floatingTrailing =
    !phone && !ios && !readerFocused ? (
      <View
        testID="shell-trailing"
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: insets.top,
          right: 16,
          height: 64,
          flexDirection: 'row',
          alignItems: 'center',
          zIndex: 30,
        }}
      >
        {trailing}
      </View>
    ) : null;

  // Slot 2: the overlay sidebar / rail with its scrim (narrow windows).
  let overlayLayer: ReactNode = null;
  if (overlay && ios) {
    overlayLayer = (
      <>
        <Pressable
          testID="sidebar-scrim"
          accessibilityRole="button"
          accessibilityLabel="Close sidebar"
          onPress={closeOverlay}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: t.scrim,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: SIDEBAR_WIDTH,
            paddingBottom: Math.max(insets.bottom, 8),
          }}
        >
          {sidebar}
        </View>
      </>
    );
  } else if (overlay) {
    overlayLayer = (
      <>
        <Pressable
          testID="rail-scrim"
          accessibilityRole="button"
          accessibilityLabel="Close navigation"
          onPress={closeOverlay}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: t.scrim,
            zIndex: 40,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: RAIL_EXPANDED_WIDTH,
            zIndex: 50,
          }}
        >
          <TabletRail {...railProps} expanded onToggle={closeOverlay} solid />
        </View>
      </>
    );
  }

  const shellInsets = {
    top: 0,
    trailing: !phone && !ios && !readerFocused ? SHELL_TRAILING_ANDROID : 0,
  };

  return (
    <ShellInsetsProvider value={shellInsets}>
      <TabBarInsetProvider
        value={
          phone ? phoneInset : miniShown ? { overlay: miniBottom + MINI_PLAYER_IOS_HEIGHT } : null
        }
      >
        <FoldTransition>
          <View
            testID={phone ? undefined : 'tablet-shell'}
            style={{ flex: 1, flexDirection: 'row', backgroundColor: t.bg }}
          >
            {leading}
            <View style={{ flex: 1, minWidth: 0 }}>
              {topBar}
              <View style={{ flex: 1 }}>
                <SafeAreaInsetsContext.Provider value={contentInsets}>
                  {nativeTabs ? nativeNavigator : navigator}
                </SafeAreaInsetsContext.Provider>
                {mini}
                {miniOverlay}
                {floatingTrailing}
              </View>
            </View>
            {overlayLayer}
          </View>
        </FoldTransition>
        {/* "What's new" after an app update: once for the whole shell, so it
            opens on every layout and whichever tab comes up first (a native
            Modal, so it sits above the tabs wherever it mounts). */}
        <ChangelogTrigger />
        {/* Saves the audiobook listening position whatever chrome shows the mini player. */}
        <AudioPositionSaver />
      </TabBarInsetProvider>
    </ShellInsetsProvider>
  );
}

/** The one shell every layout class renders (the tablet name is historical). */
export const AppShell = TabletAppShell;
