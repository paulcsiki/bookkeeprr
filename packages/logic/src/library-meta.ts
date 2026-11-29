import { formatBytes } from './format';

export type ContentTypeKey = 'manga' | 'light_novel' | 'comic' | 'ebook' | 'audiobook';

export type SeriesMetaInput = {
  contentType: ContentTypeKey;
  granularity: 'volume' | 'chapter';
  /** Owned volumes (or chapters when granularity is 'chapter'). */
  owned: number;
  /** Known total; null or 0 means unknown. */
  total: number | null;
  /** Publication status, e.g. 'releasing'. */
  status: string | null;
  /** 'EPUB', 'M4B', ... */
  primaryFormat: string | null;
  sizeBytes: number | null;
};

const LABELS: Record<ContentTypeKey, string> = {
  manga: 'MANGA',
  light_novel: 'LIGHT NOVEL',
  comic: 'COMIC',
  ebook: 'EBOOK',
  audiobook: 'AUDIOBOOK',
};

/**
 * Normalise a content type that may use the mobile short forms ('novel',
 * 'audio') to the canonical key the server and web use.
 */
export function toContentTypeKey(ct: ContentTypeKey | 'novel' | 'audio'): ContentTypeKey {
  if (ct === 'novel') return 'light_novel';
  if (ct === 'audio') return 'audiobook';
  return ct;
}

export function contentTypeLabel(ct: ContentTypeKey): string {
  return LABELS[ct];
}

function countPart(i: SeriesMetaInput): string | null {
  const total = i.total && i.total > 0 ? i.total : null;
  if (i.contentType === 'ebook' || i.contentType === 'audiobook') {
    return i.owned > 1 ? `${i.owned} BOOKS` : null;
  }
  if (i.owned <= 0 && total === null) return null;
  let unit: string;
  if (i.contentType === 'comic') {
    unit = i.owned === 1 && total === null ? 'ISSUE' : 'ISSUES';
  } else {
    unit = i.granularity === 'chapter' ? 'CH' : 'VOLS';
  }
  return total !== null ? `${i.owned} / ${total} ${unit}` : `${i.owned} ${unit}`;
}

export function seriesMetaLine(i: SeriesMetaInput): string {
  const parts = [
    countPart(i),
    i.status === 'releasing' ? 'ONGOING' : null,
    i.primaryFormat,
    i.sizeBytes != null && i.sizeBytes > 0 ? formatBytes(i.sizeBytes) : null,
  ].filter((p): p is string => !!p);
  return parts.length > 0 ? parts.join(' - ') : contentTypeLabel(i.contentType);
}
