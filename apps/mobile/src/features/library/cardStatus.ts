/**
 * Library card status rule (pure, no React): the on-disk status dot every
 * cover carries, the one-line availability footer (short on narrow grids, full
 * in the accessible label), the "new this week" marker and the cover-bottom
 * pill that only shows while downloading or on error.
 */
import type { SeriesSummary } from '@/api/schemas';
import type { BookSeriesSummary } from '@/api/schemas/book-series';
import { hasOnDisk, ownedUnits, seriesAcquisition, TYPE_LABEL } from './seriesMeta';

/** Dot states: ok = complete, warn = missing (partial or nothing), info = downloading, err = error. */
export type DotState = 'complete' | 'missing' | 'downloading' | 'error';

export const DOT_TONE: Record<DotState, 'ok' | 'warn' | 'info' | 'err'> = {
  complete: 'ok',
  missing: 'warn',
  downloading: 'info',
  error: 'err',
};

export const DOT_LABEL: Record<DotState, string> = {
  complete: 'Complete',
  missing: 'Missing',
  downloading: 'Downloading',
  error: 'Error',
};

const isLive = (p: number | null | undefined): p is number => typeof p === 'number' && p >= 0;

/**
 * The series' on-disk state. A live download (progress from the downloads
 * feed) wins, like the cover pill; then the server's error / downloading
 * health; otherwise complete when everything is owned, else missing.
 */
export function seriesDotState(
  s: SeriesSummary,
  liveProgress?: number | null | undefined,
): DotState {
  if (isLive(liveProgress)) return 'downloading';
  if (s.health === 'error') return 'error';
  if (s.health === 'downloading') return 'downloading';
  return seriesAcquisition(s) === 'complete' ? 'complete' : 'missing';
}

const single = (s: SeriesSummary) => s.contentType === 'ebook' || s.contentType === 'audio';

function ownedTotal(s: SeriesSummary): { owned: number; total: number } {
  const { owned, total } = ownedUnits(s);
  return { owned: Math.min(owned, total || owned), total };
}

/**
 * Availability text for a series card. `short` is the phone-grid form
 * ("59% on disk", "Grabbing 64%"); the long form ("16 missing · 59%",
 * "Downloading · 64%") is for wide grids and the accessible label.
 */
export function availabilityText(
  s: SeriesSummary,
  opts: { short: boolean; liveProgress?: number | null | undefined },
): string {
  const state = seriesDotState(s, opts.liveProgress);
  switch (state) {
    case 'error':
      return 'Grab failed';
    case 'downloading': {
      const pct = isLive(opts.liveProgress) ? Math.round(opts.liveProgress * 100) : null;
      if (opts.short) return pct === null ? 'Grabbing' : `Grabbing ${pct}%`;
      return pct === null ? 'Downloading' : `Downloading · ${pct}%`;
    }
    case 'complete':
      return single(s) ? 'On disk' : 'Complete';
    case 'missing': {
      if (!hasOnDisk(s)) return 'Not on disk';
      const { owned, total } = ownedTotal(s);
      if (!total) return 'Partial';
      const pct = Math.round((owned / total) * 100);
      return opts.short ? `${pct}% on disk` : `${total - owned} missing · ${pct}%`;
    }
  }
}

/** Book series availability, derived from its members (and its known total). */
export interface BookStatus {
  state: DotState;
  owned: number;
  total: number;
  short: string;
  long: string;
}

export function bookStatus(
  book: Pick<BookSeriesSummary, 'totalBooks' | 'memberCount'>,
  members: SeriesSummary[],
  liveProgress?: ReadonlyMap<number, number> | undefined,
): BookStatus {
  const states = members.map((m) => seriesDotState(m, liveProgress?.get(m.id)));
  const total = Math.max(book.totalBooks ?? 0, book.memberCount, members.length);
  const owned = members.filter((m) => m.downloaded > 0).length;
  const missing = total - owned;
  let state: DotState;
  if (states.includes('error')) state = 'error';
  else if (states.includes('downloading')) state = 'downloading';
  else state = missing > 0 || states.includes('missing') ? 'missing' : 'complete';
  const pct = total > 0 ? Math.round((owned / total) * 100) : 0;
  const short =
    state === 'error'
      ? 'Grab failed'
      : state === 'downloading'
        ? 'Grabbing'
        : state === 'complete'
          ? 'Complete'
          : missing > 0
            ? `${pct}% on disk`
            : 'Partial';
  const long =
    state === 'error'
      ? 'Grab failed'
      : state === 'downloading'
        ? 'Downloading'
        : state === 'complete'
          ? 'Complete'
          : missing > 0
            ? `${missing} missing · ${pct}%`
            : 'Partial';
  return { state, owned, total, short, long };
}

/**
 * "New this week" label, or null when nothing landed. The server only sends
 * `newestReleaseAt` inside its 7-day window; an empty label (single-file
 * ebooks, audiobooks) is still new and renders a bare NEW chip.
 */
export function freshLabel(
  s: Pick<SeriesSummary, 'newestReleaseAt' | 'newestLabel'>,
): string | null {
  if (!s.newestReleaseAt) return null;
  return s.newestLabel?.trim() ?? '';
}

/**
 * Top-right cluster on a cover: the not-monitored bell, the NEW chip, the dot.
 * Narrow grids (phone) drop the NEW chip when the series is also unmonitored,
 * and small covers (4 columns) always drop it; the primary ring alone carries
 * "new" there.
 */
export function coverCluster(
  s: Pick<SeriesSummary, 'monitored' | 'newestReleaseAt' | 'newestLabel'>,
  narrow: boolean,
  compact = false,
): { eye: boolean; newChip: boolean; ring: boolean } {
  const fresh = freshLabel(s) !== null;
  return {
    eye: !s.monitored,
    newChip: fresh && !compact && (s.monitored || !narrow),
    ring: fresh,
  };
}

/** Read button verb, content-type aware ("Listen", "Resume reading", "Read again"). */
export function readButtonLabel(s: Pick<SeriesSummary, 'contentType' | 'readState'>): string {
  const audio = s.contentType === 'audio';
  if (s.readState === 'reading') return audio ? 'Resume listening' : 'Resume reading';
  if (audio) return 'Listen';
  return s.readState === 'finished' ? 'Read again' : 'Read';
}

/** Whether a card shows the Read button: something is on disk to open. */
export function canRead(
  s: Pick<SeriesSummary, 'contentType' | 'downloaded' | 'downloadedChapters'>,
): boolean {
  return hasOnDisk(s);
}

/** Cover-bottom pill: only while downloading or on error. */
export function coverPill(
  s: SeriesSummary,
  liveProgress?: number | null | undefined,
): { tone: 'info' | 'err'; label: string; downloading: boolean } | null {
  const state = seriesDotState(s, liveProgress);
  if (state === 'error') return { tone: 'err', label: 'Error', downloading: false };
  if (state === 'downloading') {
    return {
      tone: 'info',
      label: isLive(liveProgress) ? `${Math.round(liveProgress * 100)}%` : 'Downloading',
      downloading: true,
    };
  }
  return null;
}

/**
 * Screen-reader label for a series card or row: title, type, the full
 * availability wording, then "new this week" and "not monitored" when they
 * apply, e.g. "Berserk, Manga, 6 missing · 40%, new this week: Vol 14".
 */
export function seriesCardA11yLabel(
  s: SeriesSummary,
  liveProgress?: number | null | undefined,
  onPhone = false,
  device = 'this phone',
): string {
  const fresh = freshLabel(s);
  return [
    s.title,
    TYPE_LABEL[s.contentType],
    availabilityText(s, { short: false, liveProgress }),
    fresh === null ? null : fresh ? `new this week: ${fresh}` : 'new this week',
    s.monitored ? null : 'not monitored',
    onPhone ? `on ${device}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}
