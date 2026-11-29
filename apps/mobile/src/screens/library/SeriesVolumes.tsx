import { useRoute, type RouteProp } from '@react-navigation/native';
import { SeriesDetailScreen } from '@/features/series/SeriesDetailScreen';
import type { LibraryStackParamList } from '@/navigation/types';

/**
 * Legacy route kept for deep links and older call sites: the same series
 * detail screen, opened on its Volumes tab.
 */
export default function SeriesVolumes() {
  const route = useRoute<RouteProp<LibraryStackParamList, 'SeriesVolumes'>>();
  return <SeriesDetailScreen seriesId={Number(route.params.seriesId)} initialTab="volumes" />;
}
