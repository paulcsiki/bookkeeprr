import type { ContentType } from '@bookkeeprr/types';

export type AddMonitoring = 'none' | 'all' | 'future' | 'missing';

const NEW_UNITS: Partial<Record<ContentType, string>> = {
  comic: 'issues',
};

/**
 * Description line for the "Added" toast, by content type and the monitoring
 * the series was created with. `undefined` means no description. Ebooks and
 * audiobooks are always searched for straight away (the server treats every
 * mode but `none` as `all` for them).
 */
export function addedDescription(
  contentType: ContentType,
  monitoring: AddMonitoring,
): string | undefined {
  if (contentType === 'ebook' || contentType === 'audiobook') {
    return monitoring === 'none' ? undefined : 'Searching for it now.';
  }
  if (monitoring === 'future') {
    const units = NEW_UNITS[contentType] ?? 'volumes';
    return `Watching for new ${units}. Earlier ${units} are not monitored.`;
  }
  if (monitoring === 'all' || monitoring === 'missing') return 'Searching for releases now.';
  return undefined;
}
