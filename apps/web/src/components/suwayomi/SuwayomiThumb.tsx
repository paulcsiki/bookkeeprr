'use client';

import type { ContentType } from '@bookkeeprr/types';
import { Cover } from '@/components/Cover';
import { cn } from '@/lib/utils';
import { suwayomiThumbSrc } from './api';

/**
 * A Suwayomi manga thumbnail via the admin proxy; placeholder on null/error.
 *
 * `className` sizes and positions a wrapper the cover fills. It must never land
 * on the cover itself: the shared `.cv` rule (width/height 100%) beats Tailwind
 * size utilities there, which collapsed the thumb and the text beside it.
 * Without a className the thumb fills its (sized) parent.
 */
export function SuwayomiThumb({
  url,
  title,
  className,
  contentType = 'manga',
}: {
  url: string | null;
  title: string;
  className?: string;
  contentType?: ContentType;
}): React.JSX.Element {
  return (
    <div className={cn('relative overflow-hidden', className ?? 'size-full')}>
      <Cover src={suwayomiThumbSrc(url)} contentType={contentType} title={title} loading="lazy" />
    </div>
  );
}
