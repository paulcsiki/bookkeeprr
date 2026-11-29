import {
  CommonActions,
  type NavigationAction,
  type NavigationProp,
} from '@react-navigation/native';
import type { AppTabsParamList, SettingsStackParamList } from './types';

/**
 * Open a Settings page from another tab with `SettingsHome` seeded beneath it,
 * so back returns to the Settings list instead of falling through to the tab
 * the user came from (same rootless-stack hazard as `openSeriesInLibrary`).
 */
export function openSettingsPage(
  tabNav: NavigationProp<AppTabsParamList>,
  page: Exclude<keyof SettingsStackParamList, 'UserProfile' | 'EditIndexer'>,
  params?: object,
): void {
  tabNav.dispatch(
    CommonActions.navigate('Settings', {
      state: { index: 1, routes: [{ name: 'SettingsHome' }, { name: page, params }] },
    }) as NavigationAction,
  );
}
