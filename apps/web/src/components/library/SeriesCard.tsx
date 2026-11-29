import Link from 'next/link';
import { Check, Folder } from 'lucide-react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover } from '@/components/Cover';
import { acquisitionState } from '@/lib/acquisition';
import { libraryCoverSrc } from '@/server/images/allowlist';
import type { SeriesRow } from '@/server/db/schema';
import type { AcquisitionCounts } from '@/server/db/series';
import { cardCounts, cardMetaLine } from './seriesMeta';

type Props = {
  series: SeriesRow;
  acquisition?: AcquisitionCounts;
  /** Per-type meta line; derived from the counts alone when omitted. */
  meta?: string;
  cacheEnabled?: boolean;
  /** Group display path shown as the grp-tag under the meta (flat mode). */
  groupTag?: string;
  /** Native HTML5 dnd — set by the library grid in browse mode. */
  draggable?: boolean;
  onDragStart?: React.DragEventHandler;
  /** Selection mode (convert to collection): the card toggles instead of navigating. */
  selection?: { selected: boolean; eligible: boolean; onToggle: () => void };
};

const ACQ_LABEL = {
  missing: 'Missing',
  partial: 'Partial',
  complete: 'Complete',
} as const;

/**
 * Series card — matches design's `.lib-card` pattern exactly.
 * Cover: aspect 2/3, gradient bg, hatching overlay, hover translateY -3px
 * + primary-line border + shadow. Meta: 13.5px title + 10.5px mono sub.
 */
export function SeriesCard({
  series,
  acquisition,
  meta,
  cacheEnabled = false,
  groupTag,
  draggable,
  onDragStart,
  selection,
}: Props): React.JSX.Element {
  const title =
    series.titleEnglish ?? series.titleRomaji ?? series.titleNative ?? `Series #${series.id}`;
  const metaText = meta ?? cardMetaLine(series, acquisition, null, null);
  const counts = cardCounts(series, acquisition);
  const acq = acquisitionState(counts.owned, counts.total ?? 0);
  const coverSrc = libraryCoverSrc(series.coverUrl, cacheEnabled);

  return (
    <Link
      href={`/library/${series.id}`}
      className="lib-card"
      draggable={selection ? false : draggable}
      onDragStart={onDragStart}
      {...(selection
        ? {
            role: 'checkbox',
            'aria-checked': selection.selected,
            'aria-disabled': !selection.eligible,
            'data-testid': `select-card-${series.id}`,
            style: { opacity: selection.eligible ? 1 : 0.4 },
            onClick: (e: React.MouseEvent) => {
              e.preventDefault();
              if (selection.eligible) selection.onToggle();
            },
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key !== ' ') return;
              e.preventDefault();
              if (selection.eligible) selection.onToggle();
            },
          }
        : {})}
    >
      {/* Cover */}
      <div className="cover">
        <Cover
          className="absolute inset-0"
          src={coverSrc}
          contentType={series.contentType}
          title={title}
          alt={title}
          hideType
        />

        {selection?.eligible && (
          <span
            className={`absolute right-2 top-8 z-10 grid size-6 place-items-center rounded-md border ${selection.selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-transparent'}`}
            aria-hidden
          >
            <Check className="size-4" />
          </span>
        )}

        {/* Content type pill — top-left */}
        <span className="badge-top">
          <ContentTypePill type={series.contentType} />
        </span>

        {/* Status badge — top-right */}
        <span
          className={`badge-status ${
            series.status === 'releasing'
              ? 'ok'
              : series.status === 'hiatus'
                ? 'warn'
                : series.status === 'cancelled'
                  ? 'err'
                  : ''
          }`}
          aria-label={series.status}
        >
          <span
            className="inline-block rounded-full"
            style={{
              width: 6,
              height: 6,
              background:
                series.status === 'releasing'
                  ? 'var(--color-ok)'
                  : series.status === 'hiatus'
                    ? 'var(--color-warn)'
                    : series.status === 'cancelled'
                      ? 'var(--color-err)'
                      : 'var(--color-foreground)',
            }}
          />
        </span>

        {/* Acquisition pill — bottom-left */}
        <span className={`badge-acq ${acq}`} aria-label={`Acquisition: ${ACQ_LABEL[acq]}`}>
          {ACQ_LABEL[acq]}
        </span>
      </div>

      {/* Meta */}
      <div className="meta">
        <div className="title" title={title}>
          {title}
        </div>
        <div className="sub">{metaText}</div>
        {groupTag && (
          <div className="grp-tag">
            <Folder size={11} strokeWidth={1.7} aria-hidden />
            {groupTag}
          </div>
        )}
      </div>
    </Link>
  );
}
