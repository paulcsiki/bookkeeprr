import type { SeriesRow } from '@/server/db/schema';

type MonitoringFacts = Pick<SeriesRow, 'monitoring' | 'status' | 'totalVolumes'> &
  Partial<Pick<SeriesRow, 'contentType' | 'monitoringAuto'>>;

/**
 * What the `auto` monitoring choice means for a series: `all` when it is
 * finished or cancelled or its known volume count is one or less (nothing more
 * to wait for), otherwise `future` (watch for new units). An unknown count on a
 * releasing series is not a single book.
 */
export function resolveAutoMonitoring(
  facts: Pick<SeriesRow, 'status' | 'totalVolumes'> & Partial<Pick<SeriesRow, 'contentType'>>,
): 'all' | 'future' {
  if (facts.status === 'finished' || facts.status === 'cancelled') return 'all';
  if (facts.totalVolumes != null && facts.totalVolumes <= 1) {
    // A releasing manga / comic / light novel with one volume so far is a new
    // serial, not a standalone book: keep watching for new units.
    if (isReleasingSerial(facts)) return 'future';
    return 'all';
  }
  return 'future';
}

function isReleasingSerial(
  facts: Pick<SeriesRow, 'status'> & Partial<Pick<SeriesRow, 'contentType'>>,
): boolean {
  const serial =
    facts.contentType === 'manga' ||
    facts.contentType === 'comic' ||
    facts.contentType === 'light_novel';
  return serial && facts.status === 'releasing';
}

/**
 * True when a series is on `future` monitoring but can never receive a future
 * release, so `future` is a no-op and should drop to `none`:
 *
 *  - a finished or cancelled series — publication is over, and
 *  - a single book (`totalVolumes === 1`) — a standalone ebook / novel / etc.
 *    that has no "next volume" to wait for.
 *
 * Only `future` is touched; `all` / `missing` / `none` are left as the user set
 * them (those modes still have meaning — re-grabbing missing volumes, etc.).
 *
 * Pure (no DB) so it stays unit-testable and import-cycle-free.
 */
export function shouldAutoDisableFutureMonitoring(series: MonitoringFacts): boolean {
  if (series.monitoring !== 'future') return false;
  // An `auto` series is resolved to `all` instead (see resolveAutoMonitoring):
  // it should end up fully monitored, not switched off.
  if (series.monitoringAuto) return false;
  if (series.status === 'finished' || series.status === 'cancelled') return true;
  if (series.totalVolumes != null && series.totalVolumes <= 1) {
    // A releasing manga / comic / light novel that has only one volume so far
    // is a newly started series, not a standalone book: keep waiting for more.
    if (isReleasingSerial(series)) return false;
    return true;
  }
  return false;
}
