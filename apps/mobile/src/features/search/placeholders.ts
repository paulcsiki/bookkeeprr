import { TYPE_NAME } from '@/components/kit/TypePill';
import type { ContentType } from '@/api/schemas';

/** Placeholder of a provider (Discover) search field for a content type. */
export function discoverPlaceholder(type: ContentType | 'all'): string {
  return type === 'all'
    ? 'Search manga, books, audiobooks'
    : `Search ${TYPE_NAME[type].toLowerCase()} by title or author`;
}
