import { useCallback, useContext, useEffect } from 'react';
import { NavigationRouteContext, useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { HomeStackParamList } from '@/navigation/types';

/**
 * Activity's series filter, from the series page's link (route params). It's
 * cleared on blur so the Home button always opens the full list. Shared by the
 * phone and tablet Activity layouts.
 */
export function useActivitySeriesFilter() {
  const nav = useNavigation<NavigationProp<HomeStackParamList, 'Activity'>>();
  const params = useContext(NavigationRouteContext)?.params as
    { seriesId?: string; seriesTitle?: string } | undefined;
  const clearFilter = useCallback(
    () => nav.setParams({ seriesId: undefined, seriesTitle: undefined }),
    [nav],
  );
  useEffect(() => nav.addListener('blur', clearFilter), [nav, clearFilter]);
  return { seriesId: params?.seriesId, seriesTitle: params?.seriesTitle, clearFilter };
}
