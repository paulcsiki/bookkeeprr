import type { NavigationProp } from '@react-navigation/native';
import type { RootStackParamList } from './types';

// Navigation from root-level screens (the global Search screen) into the phone
// tab shell. Like `openSeriesInLibrary`, the Library stack is seeded with
// `LibraryHome` beneath the target so back returns to the list even when the
// Library tab was never visited.

type RootNav = Pick<NavigationProp<RootStackParamList>, 'navigate'>;

function toLibrary(nav: RootNav, routes: { name: string; params?: object }[]): void {
  nav.navigate('App', {
    screen: 'Library',
    params: { state: { index: routes.length, routes: [{ name: 'LibraryHome' }, ...routes] } },
  } as never);
}

export function openSeriesFromRoot(nav: RootNav, seriesId: number | string): void {
  toLibrary(nav, [{ name: 'SeriesOverview', params: { seriesId: String(seriesId) } }]);
}

export function openBookSeriesFromRoot(nav: RootNav, bookSeriesId: number | string): void {
  toLibrary(nav, [{ name: 'BookSeriesDetail', params: { bookSeriesId: String(bookSeriesId) } }]);
}

export function openGroupFromRoot(nav: RootNav, groupId: number): void {
  nav.navigate('App', {
    screen: 'Library',
    params: { screen: 'LibraryHome', params: { groupId } },
  });
}
