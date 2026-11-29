import { useEffect, type ComponentType } from 'react';
import { View } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { PaneProvider, PANE_WIDTH } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { useLayout } from '@/responsive/useLayout';
import type { SettingsStackParamList } from '@/navigation/types';

type PageRoute = Exclude<keyof SettingsStackParamList, 'SettingsHome'>;

/** A route the two-pane Settings split can open; `ts` makes a repeat open distinct. */
export interface SettingsHomeParams {
  page?: string | undefined;
  pageParams?: object | undefined;
  /** Pages pushed over `page` (Account, then Two-factor): the pane keeps the whole chain. */
  chain?: { name: string; params?: object | undefined }[] | undefined;
  ts?: number | undefined;
}

/**
 * Opens the page in the split: resets the Settings stack to `SettingsHome`
 * seeded with the route, so the list selects it and the pane shows it. Cross-tab
 * opens (account menu, Activity, Discover) push a page above `SettingsHome`;
 * on a two-pane layout that page is the pane's, not a full-screen route. The
 * same path carries a page that was open on the cover screen when a foldable
 * unfolds.
 */
function RedirectToPane({ name, params }: { name: PageRoute; params: object | undefined }) {
  const t = useTokens();
  const navigation = useNavigation<NavigationProp<SettingsStackParamList>>();
  useEffect(() => {
    // A stack of pages (Account, then Two-factor) mounts one wrapper per page;
    // only the page on top may redirect, so the pane lands on the page in view.
    if (!navigation.isFocused()) return;
    // Carry the whole pushed chain (not just the page on top) so the pane has a
    // Back to the page below it, like the chain it held on the cover screen.
    const pages = navigation
      .getState()
      .routes.filter((r) => r.name !== 'SettingsHome' && r.name !== 'Downloads')
      .map((r) => ({ name: r.name as string, params: r.params as object | undefined }));
    const [first, ...rest] = pages.length > 0 ? pages : [{ name: name as string, params }];
    const seed: SettingsHomeParams = {
      page: first!.name,
      pageParams: first!.params,
      ...(rest.length > 0 ? { chain: rest } : {}),
      ts: Date.now(),
    };
    navigation.reset({ index: 0, routes: [{ name: 'SettingsHome', params: seed }] });
  }, [navigation, name, params]);
  return <View style={{ flex: 1, backgroundColor: t.bg }} />;
}

/**
 * Wraps a Settings page for the Settings stack. Two-pane layouts redirect into
 * the split (above); a single-column tablet shows the page as a pushed screen in
 * a readable column; phones render the page untouched.
 */
export function asSettingsRoute(name: PageRoute, Page: ComponentType): ComponentType {
  function SettingsRoute(props: { route?: { params?: object | undefined } }) {
    const layout = useLayout();
    if (layout.twoPane) return <RedirectToPane name={name} params={props.route?.params} />;
    if (layout.isTablet) {
      return (
        <PaneProvider value={{ kind: 'column', maxWidth: PANE_WIDTH }}>
          <Page />
        </PaneProvider>
      );
    }
    return <Page />;
  }
  SettingsRoute.displayName = `SettingsRoute(${name})`;
  return SettingsRoute as ComponentType;
}
