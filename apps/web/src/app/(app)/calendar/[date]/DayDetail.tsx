'use client';

import { meaningfulVolumeTitle } from '@bookkeeprr/logic';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover } from '@/components/Cover';
import { Button } from '@/components/ui/button';
import type { ContentType } from '@/server/content-type';
import type { CalendarEntry } from '@/server/db/calendar';
import { FilterChips } from '../FilterChips';
import { type TypeFilter, unitLabelBesideTitle, unmonitoredClass } from '../lib';
import { cn } from '@/lib/utils';

type Props = {
  entries: CalendarEntry[];
  initialType?: ContentType;
};

export function DayDetail({ entries, initialType }: Props): React.JSX.Element {
  const [filter, setFilter] = useState<TypeFilter>(initialType ?? 'all');

  const counts = useMemo(() => {
    const m: Partial<Record<ContentType, number>> = {};
    for (const e of entries) m[e.contentType] = (m[e.contentType] ?? 0) + 1;
    return m;
  }, [entries]);

  const filtered = useMemo(
    () => (filter === 'all' ? entries : entries.filter((e) => e.contentType === filter)),
    [entries, filter],
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-7 py-3.5">
        <FilterChips
          counts={counts}
          total={entries.length}
          selected={filter}
          onSelect={setFilter}
        />
        <span className="ml-auto font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
          Sorted by · series
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="px-7 py-16 text-center font-mono text-[12px] uppercase tracking-[0.08em] text-muted-foreground">
          No releases on this day
        </div>
      ) : (
        <ul className="py-2">
          {filtered.map((e) => (
            <ReleaseRow key={e.key} entry={e} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MonitorStatus({
  monitoring,
  preFloor,
}: {
  monitoring: CalendarEntry['monitoring'];
  preFloor?: CalendarEntry['preFloor'];
}): React.JSX.Element {
  if (preFloor === true) {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: 'var(--color-warn)' }}
        />
        Not a target (before the Future only start)
      </span>
    );
  }
  if (monitoring === 'none') {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: 'var(--color-warn)' }}
        />
        Not monitored
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--color-ok)' }} />
      Monitored · {monitoring}
    </span>
  );
}

function ReleaseRow({ entry }: { entry: CalendarEntry }): React.JSX.Element {
  const byline = [entry.author, entry.publisher].filter(Boolean).join(' · ');
  const unit = unitLabelBesideTitle(entry);
  return (
    <li>
      <Link
        href={`/library/${entry.seriesId}` as const}
        className={cn(
          'grid grid-cols-[58px_1fr_auto] items-center gap-5 border-t border-border px-7 py-3.5 first:border-t-0 hover:bg-hover',
          unmonitoredClass(entry),
        )}
      >
        <div className="relative aspect-[2/3] w-[58px] overflow-hidden rounded-md border border-border bg-muted">
          <Cover
            className="absolute inset-0"
            src={entry.coverUrl}
            contentType={entry.contentType}
            title={entry.seriesTitle}
            alt=""
          />
        </div>
        <div className="min-w-0">
          <div className="font-display text-base font-semibold leading-tight tracking-tight">
            {entry.seriesTitle}
            {unit && <span className="text-muted-foreground"> · {unit}</span>}
          </div>
          {byline && (
            <div className="mt-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
              {byline}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <ContentTypePill type={entry.contentType} />
            <MonitorStatus monitoring={entry.monitoring} preFloor={entry.preFloor} />
            {meaningfulVolumeTitle(entry.volumeTitle, entry.volumeNumber) && (
              <span className="truncate text-[12px] text-foreground/70">
                {meaningfulVolumeTitle(entry.volumeTitle, entry.volumeNumber)}
              </span>
            )}
          </div>
        </div>
        <Button variant="outline" size="sm" tabIndex={-1}>
          View
        </Button>
      </Link>
    </li>
  );
}
