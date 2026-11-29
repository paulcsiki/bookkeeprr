import { notFound } from 'next/navigation';
import { getSeries } from '@/server/db/series';
import { listVolumesBySeries } from '@/server/db/volumes';
import { listChaptersBySeries } from '@/server/db/chapters';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import { listQualityProfiles } from '@/server/db/quality-profiles';
import { listActiveDownloadsForSeries } from '@/server/db/downloads';
import { imageCacheSetting } from '@/server/db/settings/library';
import { getActor } from '@/server/auth/get-actor';
import { canManageSeries } from '@/server/auth/require-series-manager';
import { listReadChapterIds } from '@/server/db/chapter-read';
import { getSeriesResume, getVolumeReadStates } from '@/server/db/reading-progress';
import { getBookSeries, getBookSeriesForTitle } from '@/server/db/book-series';
import { mergeBooks } from '@/server/db/book-series-view';
import { getAllNamingTemplates } from '@/server/db/settings/naming';
import { deriveCurrentSeriesDir } from '@/server/importer/series-dir';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { SeriesDetail } from './SeriesDetail';
import {
  collectionSummary,
  toActiveDownload,
  type ActiveDownload,
  type CollectionSummary,
} from './view-model';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

export default async function SeriesDetailPage({ params }: Props): Promise<React.JSX.Element> {
  const { id } = await params;
  const seriesId = Number(id);
  if (!Number.isInteger(seriesId) || seriesId <= 0) notFound();

  const series = await getSeries(seriesId);
  if (!series) notFound();

  const isBook = series.contentType === 'ebook' || series.contentType === 'audiobook';
  const [volumes, chapters, libraryFiles, profiles, actor, imageCache, bookSeries, downloads] =
    await Promise.all([
      listVolumesBySeries(seriesId),
      listChaptersBySeries(seriesId),
      listLibraryFilesBySeries(seriesId),
      listQualityProfiles(),
      getActor(),
      imageCacheSetting.get(),
      isBook ? getBookSeriesForTitle(seriesId) : null,
      listActiveDownloadsForSeries(seriesId, ['queued', 'downloading', 'completed', 'importing']),
    ]);

  const isAdmin = actor?.role === 'admin';
  // Admins, and the member who added this series, may change, refresh and delete it.
  const canManage = canManageSeries(actor ? { id: actor.userId, role: actor.role } : null, series);
  const suwayomiConfigured = isSuwayomiConfigured(await suwayomiSetting.get());

  // The Settings tab shows where the series folder ACTUALLY is. rootPath can
  // be a stale conventional path when files were adopted in place elsewhere,
  // so derive the dir from the tracked files (same logic as the rename engine)
  // and fall back to rootPath only when the series has no files.
  const templates = await getAllNamingTemplates(series.contentType);
  const currentDir = deriveCurrentSeriesDir(
    libraryFiles.map((f) => f.path),
    templates.volume_subfolder.trim().length > 0,
    series.rootPath,
  );

  const readChapterIds = actor
    ? await listReadChapterIds(actor.userId, seriesId)
    : new Set<number>();
  const resume = actor ? await getSeriesResume(actor.userId, seriesId) : null;
  const volumeReadStates = actor
    ? await getVolumeReadStates(actor.userId, seriesId)
    : new Map<number, 'unread' | 'reading' | 'finished'>();

  // "Part of a collection" rail card: this title's position and a few covers.
  let collection: CollectionSummary | null = null;
  if (bookSeries) {
    const detail = await getBookSeries(bookSeries.id);
    if (detail) {
      collection = collectionSummary({
        id: bookSeries.id,
        name: bookSeries.name,
        totalBooks: bookSeries.totalBooks,
        seriesId,
        books: mergeBooks(detail),
      });
    }
  }

  // In-flight downloads, so volumes being fetched read "Downloading", not "Missing".
  const activeDownloads: ActiveDownload[] = downloads.map(toActiveDownload);

  return (
    <SeriesDetail
      series={series}
      volumes={volumes}
      chapters={chapters}
      libraryFiles={libraryFiles}
      qualityProfiles={profiles}
      isAdmin={isAdmin}
      canManage={canManage}
      cacheEnabled={imageCache.enabled}
      readChapterIds={readChapterIds}
      resume={resume}
      volumeReadStates={Array.from(volumeReadStates.entries())}
      bookSeries={bookSeries}
      collection={collection}
      activeDownloads={activeDownloads}
      currentDir={currentDir}
      suwayomiConfigured={suwayomiConfigured}
    />
  );
}
