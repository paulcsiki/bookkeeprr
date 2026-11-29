import type { ContentType } from '@bookkeeprr/types';

export type RerouteKind = 'volume' | 'chapter';

export type RerouteUnit = {
  kind: RerouteKind;
  /** Segment label: "Trade", "Issue", "Book", "Part", "Volume", "Chapter". */
  label: string;
  /** Label for the number field. */
  field: string;
};

/**
 * The unit kinds a file can be moved to in a target series. The choices follow
 * the TARGET series, never the source: books and audiobooks have no chapters,
 * and a comic's volume row is a trade while its chapter rows are issues.
 */
export function rerouteUnits(contentType: ContentType): RerouteUnit[] {
  switch (contentType) {
    case 'comic':
      return [
        { kind: 'volume', label: 'Trade', field: 'Trade number' },
        { kind: 'chapter', label: 'Issue', field: 'Issue number' },
      ];
    case 'ebook':
      return [{ kind: 'volume', label: 'Book', field: 'Book number' }];
    case 'audiobook':
      return [{ kind: 'volume', label: 'Part', field: 'Part number' }];
    default:
      return [
        { kind: 'volume', label: 'Volume', field: 'Volume number' },
        { kind: 'chapter', label: 'Chapter', field: 'Chapter number' },
      ];
  }
}

/** Human sentence for a re-route refusal, from the response `code`. */
export function rerouteErrorMessage(code: string | undefined, fallback: string): string {
  switch (code) {
    case 'destination-exists':
      return 'A file is already at that spot.';
    case 'same-destination':
      return 'The file is already there.';
    case 'source-missing':
      return 'That file is missing on disk.';
    case 'unit-not-allowed':
      return 'Books and audiobooks have no chapters.';
    default:
      return fallback;
  }
}
