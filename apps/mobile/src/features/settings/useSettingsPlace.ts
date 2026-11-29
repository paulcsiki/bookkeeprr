import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavigationRouteContext, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useLayout } from '@/responsive/useLayout';
import type { SettingsStackParamList } from '@/navigation/types';
import type { SettingsHomeParams } from '@/features/settings/tablet/paneRoutes';
import type { PaneRouteEntry } from '@/features/settings/tablet/SettingsPane';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

/** The page the split opens on (the design opens on Account). */
export const DEFAULT_PAGE: keyof SettingsStackParamList = 'MobAccount';

/** The page the two-pane split shows. */
export interface PaneTarget {
  route: keyof SettingsStackParamList;
  params?: object | undefined;
  /** Pages pushed over `route` (a chain carried from the stack on unfold). */
  chain?: PaneRouteEntry[] | undefined;
  /** Bumped on every pick so choosing the open page again returns to its root. */
  n: number;
  /** A page somebody chose (a pick or a cross-tab open), not the default Account. */
  explicit: boolean;
}

const DEFAULT_TARGET: PaneTarget = { route: DEFAULT_PAGE, n: 0, explicit: false };

export interface SettingsPlace {
  target: PaneTarget;
  /** Opens a page in the pane. */
  pick: (route: keyof SettingsStackParamList, params?: object) => void;
  /** Fed by the pane: its current route stack (root first). */
  onPaneRoutes: (routes: PaneRouteEntry[]) => void;
}

/**
 * Which Settings page is open, kept above the phone / split swap so a fold or
 * unfold keeps the user's place (spec: 2026-11-23-foldable-settings-design.md).
 *
 * Unfolded the page lives in the pane; folded it lives on the real stack. The
 * pane's target is held here (the list / pane component is remounted by the
 * swap). When the split goes away (a fold, or a tablet turning to portrait) a
 * chosen page, with any pages pushed over it inside the pane, is pushed onto
 * the Settings stack and the target resets: while folded the stack is the
 * single source of truth. The other direction needs nothing here: the route
 * wrappers redirect a pushed page into the split through the `SettingsHome` seed.
 */
export function useSettingsPlace(): SettingsPlace {
  const navigation = useNavigation<Nav>();
  const { twoPane } = useLayout();
  const seed = (useContext(NavigationRouteContext) as { params?: SettingsHomeParams } | undefined)
    ?.params;
  const handled = useRef(seed?.ts);
  const [target, setTarget] = useState<PaneTarget>(
    seed?.page
      ? {
          route: seed.page as keyof SettingsStackParamList,
          params: seed.pageParams,
          chain: seed.chain as PaneRouteEntry[] | undefined,
          n: 0,
          explicit: true,
        }
      : DEFAULT_TARGET,
  );
  // The pane's route stack (root first); null until the pane reports one.
  const chain = useRef<PaneRouteEntry[] | null>(null);

  // A cross-tab open seeds the route params; a newer `ts` opens that page.
  useEffect(() => {
    if (!seed?.page || seed.ts === handled.current) return;
    handled.current = seed.ts;
    chain.current = null;
    setTarget((prev) => ({
      route: seed.page as keyof SettingsStackParamList,
      params: seed.pageParams,
      chain: seed.chain as PaneRouteEntry[] | undefined,
      n: prev.n + 1,
      explicit: true,
    }));
  }, [seed?.page, seed?.pageParams, seed?.ts]);

  const pick = useCallback((route: keyof SettingsStackParamList, params?: object) => {
    chain.current = null;
    setTarget((prev) => ({ route, params, n: prev.n + 1, explicit: true }));
  }, []);

  const onPaneRoutes = useCallback((routes: PaneRouteEntry[]) => {
    chain.current = routes;
  }, []);

  // The split went away: carry the open page onto the stack.
  const wasTwoPane = useRef(twoPane);
  useLayoutEffect(() => {
    const was = wasTwoPane.current;
    wasTwoPane.current = twoPane;
    if (!was || twoPane) return;
    const pages = chain.current ?? [{ name: target.route, params: target.params }];
    if (target.explicit || pages.length > 1) {
      for (const page of pages) {
        // `push` takes one literal route per overload; the names come from the stack itself.
        (navigation.push as (name: string, params?: object) => void)(page.name, page.params);
      }
    }
    chain.current = null;
    setTarget((prev) => ({ ...DEFAULT_TARGET, n: prev.n + 1 }));
  }, [twoPane, target, navigation]);

  return { target, pick, onPaneRoutes };
}
