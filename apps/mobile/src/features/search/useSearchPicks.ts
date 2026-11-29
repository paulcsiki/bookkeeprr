import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { RootStackParamList } from '@/navigation/types';
import {
  openBookSeriesFromRoot,
  openGroupFromRoot,
  openSeriesFromRoot,
} from '@/navigation/openFromRoot';
import type { LibraryPicks } from './LibraryScope';

/**
 * Picks for the Library scope when search is embedded in a tablet page (the
 * iPad Search tab, the Android docked search bar): navigate into the Library
 * stack from wherever search lives. `navigate` bubbles up to the root `App`
 * route. `beforeNavigate` runs first (close the dropdown, dismiss the keyboard).
 */
export function useSearchPicks(
  findInDiscover: () => void,
  beforeNavigate?: () => void,
): LibraryPicks {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const leave = (go: () => void) => () => {
    beforeNavigate?.();
    go();
  };
  return {
    series: (id) => leave(() => openSeriesFromRoot(nav, id))(),
    collection: (id) => leave(() => openBookSeriesFromRoot(nav, id))(),
    group: (id) => leave(() => openGroupFromRoot(nav, id))(),
    findInDiscover,
  };
}
