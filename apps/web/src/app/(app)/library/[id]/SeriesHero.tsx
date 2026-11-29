'use client';

import Link from 'next/link';
import {
  BookOpen,
  CheckCircle2,
  CircleDashed,
  Eye,
  EyeOff,
  Headphones,
  MoreHorizontal,
  Search,
} from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover } from '@/components/Cover';
import { proxiedSrc } from '@/components/Cover';
import { Chip } from '@/components/series/atoms';
import { PortalMenu, type MenuItem } from '@/components/series/PortalMenu';
import { cn } from '@/lib/utils';
import { HydrationIndicator } from './HydrationIndicator';
import { MONITOR_LABEL, STATUS_LABEL, type Holdings, type ReadCta } from './view-model';
import type { SeriesRow } from '@/server/db/schema';

const STATUS_DOT: Record<SeriesRow['status'], string> = {
  releasing: 'var(--color-ok)',
  finished: 'var(--color-muted-foreground)',
  hiatus: 'var(--color-warn)',
  cancelled: 'var(--color-err)',
};

export type SeriesHeroProps = {
  seriesId: number;
  contentType: ContentType;
  title: string;
  altTitles: string | null;
  byline: string | null;
  coverSrc: string | null;
  status: SeriesRow['status'];
  monitoring: SeriesRow['monitoring'];
  kind: string | null;
  /** The kind line is a single item's own fact ("16h 10m"): normal case. */
  kindIsFact?: boolean;
  holdings: Holdings;
  format: string | null;
  size: string | null;
  cta: ReadCta | null;
  more: MenuItem[];
  onFindMissing: () => void;
  onSearchAll: () => void;
  /** Bumped after a metadata refresh so the activity pill starts polling again. */
  activityKey?: number;
  /** Acquisition units currently downloading; shows a link to Activity when > 0. */
  inFlight?: number;
};

export function SeriesHero(p: SeriesHeroProps): React.JSX.Element {
  const audio = p.contentType === 'audiobook';
  const Play = audio ? Headphones : BookOpen;
  const bg = proxiedSrc(p.coverSrc);
  return (
    <section
      className="relative rounded-3xl border border-border bg-card"
      data-testid="series-hero"
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden>
        {bg && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={bg}
            alt=""
            className="absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-3xl"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-card/30 via-card/80 to-card" />
      </div>
      <div className="relative flex flex-col gap-7 p-6 md:flex-row md:p-8">
        <div className="relative mx-auto aspect-[2/3] w-[180px] shrink-0 overflow-hidden rounded-2xl shadow-2xl shadow-black/50 md:mx-0 md:w-[208px]">
          <Cover
            className="absolute inset-0"
            src={p.coverSrc}
            contentType={p.contentType}
            title={p.title}
            alt={p.title}
            loading="eager"
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Fixed-height row: the activity pill appears inside reserved space,
              so "Fetching metadata" never pushes the page down. */}
          <div className="flex h-6 min-w-0 items-center gap-2 overflow-hidden">
            <ContentTypePill type={p.contentType} />
            {p.kind ? (
              <span
                className={cn(
                  'shrink-0 font-mono text-[12px] text-muted-foreground',
                  !p.kindIsFact && 'uppercase tracking-[0.12em]',
                )}
              >
                {p.kind}
              </span>
            ) : null}
            <HydrationIndicator key={p.activityKey ?? 0} seriesId={p.seriesId} />
          </div>
          <h1 className="mt-3 font-display text-[34px] font-semibold leading-[1.05] tracking-[-0.03em] text-foreground md:text-[44px]">
            {p.title}
          </h1>
          {p.altTitles && (
            <div className="mt-2 text-[15px] text-muted-foreground">{p.altTitles}</div>
          )}
          {p.byline && <div className="mt-1 text-[15px] text-foreground/85">{p.byline}</div>}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Chip dot={STATUS_DOT[p.status]}>{STATUS_LABEL[p.status]}</Chip>
            <Chip icon={p.monitoring === 'none' ? EyeOff : Eye}>{MONITOR_LABEL[p.monitoring]}</Chip>
            <Chip icon={p.holdings.ownedNone ? CircleDashed : CheckCircle2}>
              <span className="font-mono tabular-nums">
                {p.holdings.owned} of {p.holdings.total}
              </span>{' '}
              {p.holdings.noun}
            </Chip>
            {(p.inFlight ?? 0) > 0 && (
              <Link
                href={`/activity?series=${p.seriesId}`}
                className="font-mono text-[12.5px] text-primary hover:underline"
              >
                {`${p.inFlight} downloading · View in Activity`}
              </Link>
            )}
            {(p.format || p.size) && (
              <span className="font-mono text-[12.5px] text-muted-foreground">
                {[p.format, p.size].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>

          <div className="mt-auto flex flex-col gap-3 pt-6 lg:flex-row lg:items-end">
            {p.cta ? (
              <Link
                href={p.cta.href}
                data-testid="hero-read"
                className="group flex w-full items-center gap-4 rounded-2xl bg-primary py-3 pl-3 pr-5 text-left text-primary-foreground shadow-xl shadow-black/30 transition hover:brightness-110 lg:w-[400px]"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-foreground/15">
                  <Play className="size-6" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-semibold leading-tight">
                    {p.cta.label}
                  </span>
                  {p.cta.detail && (
                    <span className="mt-0.5 block truncate font-mono text-[12.5px] opacity-80">
                      {p.cta.detail}
                    </span>
                  )}
                  {p.cta.pct != null && (
                    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-primary-foreground/20">
                      <span
                        className="block h-full rounded-full bg-primary-foreground"
                        style={{ width: `${p.cta.pct}%` }}
                      />
                    </span>
                  )}
                </span>
              </Link>
            ) : (
              <div className="flex items-center gap-3 rounded-2xl border border-dashed border-border bg-elevated px-4 py-3 text-[14px] text-muted-foreground">
                <CircleDashed className="size-5 shrink-0" aria-hidden /> Nothing on disk yet. Search
                for a release to get started.
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {p.holdings.ownedNone ? (
                <button
                  type="button"
                  onClick={p.onSearchAll}
                  className="inline-flex h-12 items-center gap-2 rounded-xl border border-border bg-elevated px-4 text-[14px] font-medium text-foreground hover:bg-hover"
                >
                  <Search className="size-4" aria-hidden /> Search releases
                </button>
              ) : p.holdings.missing > 0 ? (
                <button
                  type="button"
                  onClick={p.onFindMissing}
                  className="inline-flex h-12 items-center gap-2 rounded-xl border border-border bg-elevated px-4 text-[14px] font-medium text-foreground hover:bg-hover"
                >
                  <Search className="size-4" aria-hidden /> Find missing ({p.holdings.missing})
                </button>
              ) : null}
              <PortalMenu
                label="Series actions"
                width={260}
                align="left"
                items={p.more}
                renderTrigger={(t) => (
                  <button
                    type="button"
                    aria-label="More actions"
                    {...t}
                    className="grid size-12 place-items-center rounded-xl border border-border bg-elevated text-muted-foreground transition hover:bg-hover hover:text-foreground"
                  >
                    <MoreHorizontal className="size-5" aria-hidden />
                  </button>
                )}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
