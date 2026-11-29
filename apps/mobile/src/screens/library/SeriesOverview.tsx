import { useRoute, type RouteProp } from '@react-navigation/native';
import { SeriesDetailScreen } from '@/features/series/SeriesDetailScreen';
import type { LibraryStackParamList } from '@/navigation/types';

/** Series detail, opened on the Overview tab. */
export default function SeriesOverview() {
  const route = useRoute<RouteProp<LibraryStackParamList, 'SeriesOverview'>>();
  return <SeriesDetailScreen seriesId={Number(route.params.seriesId)} />;
}
