/**
 * "View in Activity" from a series opens the Home stack's Activity screen
 * cross-tab. On a cold start from a deep link the Library tab is the first one
 * rendered, so the lazy Home stack has never mounted. React Navigation 7 makes
 * a bare nested `screen` the ONLY route of a navigator that has not rendered
 * yet, which strands the user on Activity with no Dashboard beneath it.
 * `openActivityForSeries` must keep the Dashboard underneath.
 */
// The global safe-area mock (tests/setup.ts) returns zero insets but does not
// export the SafeAreaInsetsContext / SafeAreaFrameContext that
// @react-navigation/bottom-tabs' BottomTabView reads `.Consumer` from. Provide
// real contexts here so the bottom-tab navigator mounts in jsdom/node.
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
  const FRAME = { x: 0, y: 0, width: 375, height: 812 };
  const SafeAreaInsetsContext = React.createContext(INSETS);
  const SafeAreaFrameContext = React.createContext(FRAME);
  return {
    useSafeAreaInsets: () => INSETS,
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

import { render, act } from '@testing-library/react-native';
import { Text } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
  type NavigationState,
  type PartialState,
  type NavigatorScreenParams,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { openActivityForSeries } from '@/navigation/openSeriesInLibrary';

function Stub({ label }: { label: string }) {
  return <Text>{label}</Text>;
}

type ActivityParams = { seriesId?: string; seriesTitle?: string } | undefined;
type HomeStackParamList = { Dashboard: undefined; Calendar: undefined; Activity: ActivityParams };
type LibraryStackParamList = { LibraryHome: undefined; SeriesOverview: { seriesId: string } };
type TabsParamList = {
  Home: NavigatorScreenParams<HomeStackParamList>;
  Library: NavigatorScreenParams<LibraryStackParamList>;
};

const HomeStackNav = createNativeStackNavigator<HomeStackParamList>();
function HomeStack() {
  return (
    <HomeStackNav.Navigator initialRouteName="Dashboard" screenOptions={{ headerShown: false }}>
      <HomeStackNav.Screen name="Dashboard">{() => <Stub label="Dashboard" />}</HomeStackNav.Screen>
      <HomeStackNav.Screen name="Calendar">{() => <Stub label="Calendar" />}</HomeStackNav.Screen>
      <HomeStackNav.Screen name="Activity">{() => <Stub label="Activity" />}</HomeStackNav.Screen>
    </HomeStackNav.Navigator>
  );
}

const LibraryStackNav = createNativeStackNavigator<LibraryStackParamList>();
function LibraryStack() {
  return (
    <LibraryStackNav.Navigator
      initialRouteName="LibraryHome"
      screenOptions={{ headerShown: false }}
    >
      <LibraryStackNav.Screen name="LibraryHome">
        {() => <Stub label="LibraryHome" />}
      </LibraryStackNav.Screen>
      <LibraryStackNav.Screen name="SeriesOverview">
        {() => <Stub label="SeriesOverview" />}
      </LibraryStackNav.Screen>
    </LibraryStackNav.Navigator>
  );
}

const Tab = createBottomTabNavigator<TabsParamList>();

type AnyState = NavigationState | PartialState<NavigationState>;
function findRoute(state: AnyState | undefined, name: string): AnyState | undefined {
  if (!state?.routes) return undefined;
  for (const r of state.routes) {
    if (r.name === name) return (r.state as AnyState) ?? undefined;
    if (r.state) {
      const hit = findRoute(r.state as AnyState, name);
      if (hit) return hit;
    }
  }
  return undefined;
}
const routeNames = (s: AnyState | undefined) => (s?.routes ?? []).map((r) => r.name);
function focusedRouteName(state: AnyState | undefined): string | undefined {
  if (!state?.routes) return undefined;
  const r = state.routes[state.index ?? state.routes.length - 1];
  if (!r) return undefined;
  return r.state ? focusedRouteName(r.state as AnyState) : r.name;
}

/** Cold start on the Library tab (deep link): Home has never rendered. */
async function renderFromLibrary() {
  const navRef = createNavigationContainerRef<TabsParamList>();
  await act(async () => {
    await render(
      <NavigationContainer ref={navRef as never}>
        <Tab.Navigator initialRouteName="Library" screenOptions={{ headerShown: false }}>
          <Tab.Screen name="Home" component={HomeStack} />
          <Tab.Screen name="Library" component={LibraryStack} />
        </Tab.Navigator>
      </NavigationContainer>,
    );
  });
  await act(async () => {
    navRef.navigate('Library', { screen: 'SeriesOverview', params: { seriesId: '7' } });
  });
  expect(findRoute(navRef.getRootState(), 'Home')).toBeUndefined();
  return navRef;
}

const params = { seriesId: '7', seriesTitle: 'Vinland Saga' };

describe('View in Activity from a series', () => {
  it('confirms the hazard: a bare nested navigate leaves Activity rootless', async () => {
    const navRef = await renderFromLibrary();
    await act(async () => {
      navRef.navigate('Home', { screen: 'Activity', params });
    });
    expect(routeNames(findRoute(navRef.getRootState(), 'Home'))).toEqual(['Activity']);
  });

  it('keeps the Dashboard beneath Activity when Home has never rendered', async () => {
    const navRef = await renderFromLibrary();
    await act(async () => {
      openActivityForSeries(navRef as never, params);
    });
    const home = findRoute(navRef.getRootState(), 'Home');
    expect(routeNames(home)).toEqual(['Dashboard', 'Activity']);
    expect(focusedRouteName(navRef.getRootState())).toBe('Activity');
    expect(home?.routes?.[1]?.params).toEqual(params);
    await act(async () => {
      navRef.goBack();
    });
    expect(focusedRouteName(navRef.getRootState())).toBe('Dashboard');
  });

  it('pushes onto an already-visited Home stack', async () => {
    const navRef = await renderFromLibrary();
    await act(async () => {
      navRef.navigate('Home', { screen: 'Dashboard' });
    });
    await act(async () => {
      navRef.navigate('Library', { screen: 'SeriesOverview', params: { seriesId: '7' } });
    });
    await act(async () => {
      openActivityForSeries(navRef as never, params);
    });
    expect(routeNames(findRoute(navRef.getRootState(), 'Home'))).toEqual(['Dashboard', 'Activity']);
    expect(focusedRouteName(navRef.getRootState())).toBe('Activity');
  });
});
