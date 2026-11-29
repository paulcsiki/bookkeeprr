import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { RootStackParamList, SearchParams } from './types';

// Shell-owned navigation contract (which route, which scope) for chrome that
// screens place themselves, e.g. the Library's Add actions.

/** Opens the global Search screen. Navigate bubbles from any stack up to the root. */
export function useOpenSearch(): (params: SearchParams) => void {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  return (params) => nav.navigate('Search', params);
}
