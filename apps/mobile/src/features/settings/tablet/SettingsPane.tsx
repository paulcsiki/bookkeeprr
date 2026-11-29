import { useEffect, useRef } from 'react';
import type { NavigationHelpers, ParamListBase } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTokens } from '@/theme/ThemeProvider';
import type { SettingsStackParamList } from '@/navigation/types';
import { SETTINGS_PAGES } from '@/features/settings/settingsPages';

/** One route of the pane's stack, as the Settings stack would push it. */
export interface PaneRouteEntry {
  name: keyof SettingsStackParamList;
  params?: object | undefined;
}

const PaneStack = createNativeStackNavigator<SettingsStackParamList>();

/** Pages that open as their own full-screen route instead of inside the pane. */
const OUTSIDE_PANE: ReadonlySet<string> = new Set(['Downloads']);

/**
 * The trailing pane of the tablet Settings split: a stack of its own holding
 * every Settings page, rooted at the page picked in the list. A page's own
 * pushes (Two-factor, Add indexer, Replay run, ...) stack inside the pane and
 * the pane header shows a back button below the root; routes the pane does not
 * hold (Downloads) bubble up to the Settings stack and open full screen.
 * Pages are the phone components, unchanged: `Screen` draws the pane header
 * because a `PaneProvider` sits above this component.
 *
 * A new pick (`pick` changes) resets the pane's stack to the picked page. The
 * navigator stays mounted: remounting a native stack in place (a new `key`
 * per pick) left the previous page on screen on iPad from the second pick on.
 */
export function SettingsPane({
  route,
  params,
  chain,
  pick,
  onRoutesChange,
}: {
  route: keyof SettingsStackParamList;
  params?: object | undefined;
  /** Pages pushed over `route` when the pane opens (the chain carried from the stack). */
  chain?: PaneRouteEntry[] | undefined;
  /** Bumped on every pick (also of the open page: back to its root). */
  pick: number;
  /** Called with the pane's whole route stack whenever it changes (root first). */
  onRoutesChange?: ((routes: PaneRouteEntry[]) => void) | undefined;
}) {
  const t = useTokens();
  const nav = useRef<NavigationHelpers<ParamListBase> | null>(null);
  const shown = useRef(pick);
  // The whole route list a pick opens: the page, then any pages pushed over it.
  const routesFor = () => [{ name: route, params }, ...(chain ?? [])];
  useEffect(() => {
    if (shown.current === pick) return;
    shown.current = pick;
    const routes = routesFor();
    nav.current?.reset({ index: routes.length - 1, routes });
  }, [pick, route, params, chain]);
  // Mounted with a chain (the stack unfolded): open on the top page with Back below.
  useEffect(() => {
    if (!chain?.length) return;
    const routes = routesFor();
    nav.current?.reset({ index: routes.length - 1, routes });
  }, []);
  return (
    <PaneStack.Navigator
      initialRouteName={route}
      layout={({ children, navigation }) => {
        nav.current = navigation as unknown as NavigationHelpers<ParamListBase>;
        return <>{children}</>;
      }}
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: { backgroundColor: t.bg },
      }}
      screenListeners={{
        state: (e) => {
          const routes = (e.data as { state?: { routes?: PaneRouteEntry[] } } | undefined)?.state
            ?.routes;
          if (routes) {
            onRoutesChange?.(routes.map(({ name, params }) => ({ name, params })));
          }
        },
      }}
    >
      {SETTINGS_PAGES.filter(([name]) => !OUTSIDE_PANE.has(name)).map(([name, component]) => (
        <PaneStack.Screen
          key={name}
          name={name}
          component={component}
          {...(name === route && params ? { initialParams: params as never } : {})}
        />
      ))}
    </PaneStack.Navigator>
  );
}
