import { notFound } from 'next/navigation';
import { parseReadableKey } from '@bookkeeprr/types';
import { getBookSeries } from '@/server/db/book-series';
import { mergeBooks } from '@/server/db/book-series-view';
import { imageCacheSetting } from '@/server/db/settings/library';
import { getActor } from '@/server/auth/get-actor';
import { getSeriesReadStates, getSeriesResume } from '@/server/db/reading-progress';
import { BookSeriesDetailView, type CollectionBook } from './BookSeriesDetail';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

function readerHref(readableKey: string): string | null {
  try {
    const p = parseReadableKey(readableKey);
    return p.kind === 'audio' ? `/read/v/${p.volumeId}` : `/read/f/${p.fileId}`;
  } catch {
    return null;
  }
}

export default async function BookSeriesPage({ params }: Props): Promise<React.JSX.Element> {
  const { id: idStr } = await params;
  const id = parseInt(idStr, 10);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const detail = await getBookSeries(id);
  if (!detail) notFound();

  const [imageCache, actor] = await Promise.all([imageCacheSetting.get(), getActor()]);

  const { bookSeries, members } = detail;
  const readStates = actor
    ? await getSeriesReadStates(actor.userId)
    : new Map<number, 'unread' | 'reading' | 'finished'>();

  // Per-book read state; books being read carry their resume link and percent.
  const books: CollectionBook[] = await Promise.all(
    mergeBooks(detail).map(async (b) => {
      const state =
        b.owned && b.seriesId != null ? (readStates.get(b.seriesId) ?? 'unread') : 'unread';
      let pct: number | null = null;
      let resumeHref: string | null = null;
      if (state === 'reading' && actor && b.seriesId != null) {
        const r = await getSeriesResume(actor.userId, b.seriesId);
        if (r) {
          pct = Math.round(r.position * 100);
          resumeHref = readerHref(r.readableKey);
        }
      }
      return { ...b, read: state, pct, resumeHref };
    }),
  );

  const coverUrl = bookSeries.coverUrl ?? members[0]?.series.coverUrl ?? null;
  const author = members.find((m) => m.series.author)?.series.author ?? null;

  return (
    <BookSeriesDetailView
      id={bookSeries.id}
      name={bookSeries.name}
      contentType={bookSeries.contentType}
      coverUrl={coverUrl}
      author={author}
      totalBooks={bookSeries.totalBooks}
      memberCount={members.length}
      description={bookSeries.description}
      books={books}
      isAdmin={actor?.role === 'admin'}
      cacheEnabled={imageCache.enabled}
    />
  );
}
