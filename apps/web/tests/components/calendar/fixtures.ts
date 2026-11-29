import type { CalendarEntry } from '@/server/db/calendar';

export function entry(over: Partial<CalendarEntry> = {}): CalendarEntry {
  return {
    date: '2026-11-10',
    kind: 'volume',
    chapterId: null,
    chapterNumber: null,
    volumeId: 1,
    volumeNumber: 3,
    volumeTitle: null,
    seriesId: 10,
    seriesTitle: 'Berserk',
    contentType: 'manga',
    coverUrl: null,
    author: null,
    publisher: null,
    monitoring: 'all',
    futureFloor: null,
    preFloor: false,
    ...over,
    key: over.key ?? (over.chapterId != null ? `c${over.chapterId}` : `v${over.volumeId ?? 1}`),
  } as CalendarEntry;
}
