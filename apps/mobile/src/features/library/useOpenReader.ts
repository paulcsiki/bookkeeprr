import { isOnlineNow } from '@/state/connectivityStore';
import { toast } from '@/components/kit';
import { useFetchSeriesDetail } from '@/api/hooks';
import { useFetchSeriesChapters } from '@/api/hooks/useSeriesDetail';
import type { SeriesSummary } from '@/api/schemas';
import type { LibraryStackParamList } from '@/navigation/types';
import { needsChapters, pickReadTarget } from './SeriesActionsSheet';

type ReaderParams = LibraryStackParamList['Reader'];

/**
 * The Library's Read / Listen / Resume action: resolve what to open (an
 * unfinished owned volume, or a manga / comic's next chapter file) from the
 * series detail, then hand the reader params to `open`. Nothing readable falls
 * back to opening the series. Offline the chapters fetch would pause forever,
 * so it opens by volume then.
 */
export function useOpenReader(
  open: (params: ReaderParams) => void,
  openSeries: (s: SeriesSummary) => void,
): (s: SeriesSummary) => void {
  const fetchDetail = useFetchSeriesDetail();
  const fetchChapters = useFetchSeriesChapters();
  return (s) => {
    Promise.all([
      fetchDetail(s.id),
      needsChapters(s) && isOnlineNow() ? fetchChapters(s.id) : undefined,
    ])
      .then(([detail, chapters]) => {
        const target = pickReadTarget(s.contentType, detail.volumesList, chapters);
        if (!target) {
          toast({ message: 'Nothing to open yet', tone: 'info' });
          openSeries(s);
          return;
        }
        open({ ...target, coverUrl: s.coverUrl, title: s.title, contentType: s.contentType });
      })
      .catch(() =>
        toast({
          message:
            s.contentType === 'audio' ? "Couldn't open the player" : "Couldn't open the reader",
          tone: 'err',
        }),
      );
  };
}
