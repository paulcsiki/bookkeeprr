import type { ContentTypeKey } from './library-meta';

interface UnitInput {
  contentType: ContentTypeKey;
  volumeNumber: number | null;
  volumeTitle: string | null;
}

/** Short label for one release/volume, per content type. Falls back to the series title. */
export function releaseUnitLabel(e: UnitInput & { seriesTitle: string }): string {
  const n = e.volumeNumber;
  switch (e.contentType) {
    case 'comic':
      return n != null ? `#${n}` : (e.volumeTitle ?? e.seriesTitle);
    case 'audiobook':
      return e.volumeTitle ?? e.seriesTitle;
    case 'ebook':
      return n != null ? `Book ${n}` : (e.volumeTitle ?? e.seriesTitle);
    default:
      return n != null ? `Vol. ${n}` : (e.volumeTitle ?? e.seriesTitle);
  }
}

/** Reading/listening position label for "continue" cards; null when nothing is known. */
export function continuePositionLabel(e: UnitInput): string | null {
  const n = e.volumeNumber;
  switch (e.contentType) {
    case 'comic':
      return n != null ? `Issue ${n}` : e.volumeTitle;
    case 'ebook':
    case 'audiobook':
      return e.volumeTitle;
    default:
      return n != null ? `Vol. ${n}` : e.volumeTitle;
  }
}
