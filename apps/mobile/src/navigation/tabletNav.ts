import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import type { TabletTabsParamList } from './types';
import type { ContentType } from '@/api/schemas';
import { isReaderFocused } from './focus';

export { isReaderFocused };

/** Destinations of the tablet shell chrome (Search is an iPad tab only). */
export type TabletNavKey = 'home' | 'library' | 'discover' | 'settings' | 'search';

export const KEY_TO_ROUTE: Record<TabletNavKey, keyof TabletTabsParamList> = {
  home: 'Home',
  library: 'Library',
  discover: 'Discover',
  settings: 'Settings',
  search: 'Search',
};

export const ROUTE_TO_KEY: Record<string, TabletNavKey> = {
  Home: 'home',
  Library: 'library',
  Discover: 'discover',
  Settings: 'settings',
  Search: 'search',
};

export const CONTENT_TYPE_ORDER: readonly ContentType[] = [
  'manga',
  'comic',
  'novel',
  'ebook',
  'audio',
];

/**
 * Navigates the tab navigator from the shell chrome: emits `tabPress` (so the
 * navigator's built-in pop-to-top fires on a re-tap of the focused tab), then
 * navigates only when the tab is not already focused and the event was not
 * prevented. Same contract the phone `ShellTabBar` has.
 */
export function makeTabNavigate(
  state: BottomTabBarProps['state'],
  navigation: BottomTabBarProps['navigation'],
) {
  return (key: TabletNavKey) => {
    const route = state.routes.find((r) => r.name === KEY_TO_ROUTE[key]);
    if (!route) return;
    const isFocused = state.routes[state.index]?.key === route.key;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name as never);
  };
}

/** The focused tab as a chrome key (Home when nothing matches). */
export function activeKey(state: BottomTabBarProps['state'] | null): TabletNavKey {
  const name = state?.routes[state.index]?.name;
  return (name && ROUTE_TO_KEY[name]) || 'home';
}
