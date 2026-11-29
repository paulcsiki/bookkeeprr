import { enqueueJob, listJobsByKind } from '@/server/db/jobs';
import { getSeries } from '@/server/db/series';
import { getMediaRoot } from '@/server/content-type/paths';

export type DispatchResult =
  { kind: 'enqueued'; jobId: number; jobKind: string } | { kind: 'noop'; message: string };

function pendingSeriesId(payloadJson: string): unknown {
  try {
    return (JSON.parse(payloadJson) as { seriesId?: unknown })?.seriesId;
  } catch {
    return undefined;
  }
}

export async function dispatchReadarrCommand(
  name: string,
  body: Record<string, unknown>,
): Promise<DispatchResult> {
  const lc = name.toLowerCase();
  const rawAuthorId = body.authorId;
  const authorId = typeof rawAuthorId === 'number' ? rawAuthorId : Number(rawAuthorId);
  const hasAuthorId = Number.isInteger(authorId) && authorId > 0;

  if (lc === 'refreshauthor' || lc === 'refreshbook' || lc === 'refreshauthors') {
    if (!hasAuthorId) return { kind: 'noop', message: 'no authorId' };
    const series = await getSeries(authorId);
    if (series === null) return { kind: 'noop', message: 'no matching series' };
    const jobKind = series.contentType === 'comic' ? 'comicvine_hydrate' : 'metadata_hydrate';
    const jobId = await enqueueJob(jobKind, { seriesId: authorId });
    return { kind: 'enqueued', jobId, jobKind };
  }

  if (lc === 'authorsearch' || lc === 'booksearch' || lc === 'missingbooksearch') {
    if (!hasAuthorId) return { kind: 'noop', message: 'no authorId' };
    const series = await getSeries(authorId);
    if (series === null) return { kind: 'noop', message: 'no matching series' };
    // A search for this one series, drained every minute (the global missing
    // search runs on its own schedule). A search already pending is reused.
    const jobKind = 'series_release_search';
    const pending = (await listJobsByKind(jobKind)).find(
      (j) => j.status === 'pending' && pendingSeriesId(j.payloadJson) === authorId,
    );
    const jobId = pending?.id ?? (await enqueueJob(jobKind, { seriesId: authorId }));
    return { kind: 'enqueued', jobId, jobKind };
  }

  if (lc === 'rescanfolders') {
    const jobId = await enqueueJob('library_scan', { rootPath: await getMediaRoot() });
    return { kind: 'enqueued', jobId, jobKind: 'library_scan' };
  }

  return { kind: 'noop', message: `unsupported command: ${name}` };
}
