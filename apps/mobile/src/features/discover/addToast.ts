import type { ContentType } from '@/api/schemas';
import type { Monitoring } from '@/api/add-body';

/**
 * Description line for the "Added" toast, by content type and the monitoring
 * the add body sent. Mirrors the web helper (`add-toast-copy.ts`). Ebooks and
 * audiobooks are always searched for straight away (the server treats every
 * mode but `none` as `all` for them). `undefined` means no description.
 */
export function addedDescription(
  contentType: ContentType,
  monitoring: Monitoring,
): string | undefined {
  if (contentType === 'ebook' || contentType === 'audio') {
    return monitoring === 'none' ? undefined : 'Searching for it now.';
  }
  if (monitoring === 'future') {
    const units = contentType === 'comic' ? 'issues' : 'volumes';
    return `Watching for new ${units}. Earlier ${units} are not monitored.`;
  }
  if (monitoring === 'all' || monitoring === 'missing') return 'Searching for releases now.';
  return undefined;
}

/** The created series id from a `POST /api/series` response (`{ id }` or the full row). */
export function createdSeriesId(res: unknown): string | null {
  if (res && typeof res === 'object') {
    const id = (res as { id?: unknown }).id;
    if (typeof id === 'number' || (typeof id === 'string' && id)) return String(id);
  }
  return null;
}

/**
 * The concrete monitoring a `POST /api/series` reply reports (manga and comic
 * replies carry the row; others only `{ id }`), so a quick add sent as `auto`
 * toasts what the server actually chose.
 */
export function createdMonitoring(res: unknown): Monitoring | null {
  if (res && typeof res === 'object') {
    const m = (res as { monitoring?: unknown }).monitoring;
    if (m === 'all' || m === 'missing' || m === 'future' || m === 'none') return m;
  }
  return null;
}
