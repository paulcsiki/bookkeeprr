'use client';

import type { ReactNode } from 'react';

/**
 * The preview shown above the progress rail while hovering or dragging: an
 * optional per-type thumbnail (a comic page, a cover) beside the target
 * location in mono and a short context line (the chapter). Rendered inside the
 * rail's bubble frame, so it only lays out content; colours come from the
 * `--reader-*` palette.
 */
export function ScrubBubble({
  location,
  context,
  thumb,
}: {
  /** Mono "where": `Page 34`, `41%`, `1:02:10`. */
  location: string;
  /** Short context line, usually the chapter title. */
  context?: string;
  /** Optional thumbnail node (a 2:3 page image). */
  thumb?: ReactNode;
}): React.JSX.Element {
  return (
    <div className={thumb ? 'flex w-[180px] items-center gap-3' : 'w-[200px]'}>
      {thumb ? (
        <div className="relative aspect-[2/3] w-[56px] shrink-0 overflow-hidden rounded bg-[var(--reader-page)]">
          {thumb}
        </div>
      ) : null}
      <div className="min-w-0 text-left">
        <div className="font-mono text-[12px] font-semibold text-[var(--reader-ink)]">
          {location}
        </div>
        {context ? (
          <div className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[var(--reader-ink-soft)]">
            {context}
          </div>
        ) : null}
      </div>
    </div>
  );
}
