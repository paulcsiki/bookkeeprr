// Client-safe: no db / node imports. Shared by the calendar pages and the iCal feed.
import { releaseUnitLabel } from '@bookkeeprr/logic';
import type { CalendarEntry } from '@/server/db/calendar';

/**
 * The unit a calendar entry releases: "Vol. 3", "#51", "Book 2" for volume
 * entries (or the title when there is no number), "#51" for a comic issue and
 * "Ch. 12" for other chapter entries.
 */
export function calendarUnitLabel(e: CalendarEntry): string {
  if (e.kind === 'chapter') {
    const n = e.chapterNumber ?? '';
    return e.contentType === 'comic' ? `#${n}` : `Ch. ${n}`;
  }
  return releaseUnitLabel({
    contentType: e.contentType,
    volumeNumber: e.volumeNumber,
    volumeTitle: e.volumeTitle,
    seriesTitle: e.seriesTitle,
  });
}
