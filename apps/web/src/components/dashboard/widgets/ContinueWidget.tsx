import Link from 'next/link';
import { BookOpen, Compass, Library, Play } from 'lucide-react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover } from '@/components/Cover';
import { relativeTime } from '@/components/dashboard';
import { cn } from '@/lib/utils';
import type { ContinueItem } from '../../../app/(app)/dashboard/data';
import { WidgetEmpty } from './WidgetEmpty';
import { BTN, DashCover, SeeAll, WidgetCard, WidgetHead } from './parts';

function positionLine(it: ContinueItem): string {
  const bits: string[] = [];
  if (it.positionLabel) bits.push(it.positionLabel);
  if (it.lastReadAt) bits.push(relativeTime(new Date(it.lastReadAt)));
  return bits.join(' · ');
}

/**
 * Continue reading: a hero for the most recently read title (cover, type pill,
 * title, position, progress, Resume / Series) whose content is centred
 * vertically in its pane, plus an "Also in progress" shelf of the rest. Empty
 * install keeps the card and shows the "Nothing in progress" prompt.
 */
export function ContinueWidget({ items }: { items: ContinueItem[] }): React.JSX.Element {
  if (items.length === 0) {
    return (
      <WidgetCard>
        <WidgetHead icon={BookOpen} title="Continue reading" />
        <WidgetEmpty
          variant="primary"
          icon={<BookOpen />}
          title="Nothing in progress"
          body="Open anything in your library and it will wait for you here, at the exact page, issue or timestamp you stopped."
          action={
            <Link href="/library" className={cn(BTN.base, BTN.sm, BTN.primary)}>
              <Library className="size-[15px]" aria-hidden /> Open library
            </Link>
          }
          secondary={{ label: 'Discover', href: '/discover' }}
          minHeight={200}
        />
      </WidgetCard>
    );
  }

  const [hero, ...rest] = items as [ContinueItem, ...ContinueItem[]];
  const audio = hero.contentType === 'audiobook';
  // Without a reader target the button opens the series page: it only says
  // Resume when it really resumes in the reader.
  const resumes = hero.readerHref !== null;
  const heroHref = hero.readerHref ?? `/library/${hero.seriesId}`;
  const heroLine = positionLine(hero);

  return (
    <section
      aria-label="Continue reading"
      className="overflow-hidden rounded-2xl border border-border bg-card"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,520px)_minmax(0,1fr)]">
        {/* hero: the most recent title, vertically centred in its pane */}
        <div
          data-testid="continue-hero"
          className="relative flex items-center overflow-hidden border-b border-border p-5 lg:border-r lg:border-b-0"
        >
          {hero.coverUrl && (
            <div
              className="pointer-events-none absolute inset-0 scale-125 opacity-25 blur-3xl"
              aria-hidden
            >
              <Cover
                src={hero.coverUrl}
                contentType={hero.contentType}
                alt=""
                hideType
                fallback="icon"
              />
            </div>
          )}
          <div
            className="pointer-events-none absolute inset-0 bg-linear-to-r from-card/40 to-card"
            aria-hidden
          />
          <div className="relative flex w-full items-center gap-5">
            <DashCover
              src={hero.coverUrl}
              title={hero.title}
              contentType={hero.contentType}
              className="aspect-[2/3] w-[148px] shadow-2xl shadow-black/40"
            />
            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                <BookOpen className="size-3" aria-hidden /> Up next
              </div>
              <div className="mt-3">
                <ContentTypePill type={hero.contentType} variant="solid" />
              </div>
              <h3 className="mt-2 line-clamp-2 font-display text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground">
                {hero.title}
              </h3>
              {heroLine && (
                <div className="mt-1.5 font-mono text-[13px] text-muted-foreground">{heroLine}</div>
              )}
              <div className="pt-4">
                <div className="mb-1.5 flex items-baseline justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Progress
                  </span>
                  <span className="font-mono text-[13.5px] font-semibold tabular-nums text-foreground">
                    {hero.pct}%
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    data-testid="minibook-progress"
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${hero.pct}%` }}
                  />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={heroHref} className={cn(BTN.base, BTN.md, BTN.primary)}>
                    {audio ? (
                      <Play className="size-[15px]" aria-hidden />
                    ) : (
                      <BookOpen className="size-[15px]" aria-hidden />
                    )}
                    {resumes ? (audio ? 'Resume listening' : 'Resume reading') : 'Open'}
                  </Link>
                  {resumes && (
                    <Link
                      href={`/library/${hero.seriesId}`}
                      className={cn(BTN.base, BTN.md, BTN.ghost)}
                    >
                      Series
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* shelf: everything else in progress */}
        <div className="flex min-w-0 flex-col p-5">
          <div className="mb-3 flex items-center gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Also in progress
            </span>
            <span className="rounded-full bg-elevated-2 px-1.5 py-px font-mono text-[11px] tabular-nums text-muted-foreground">
              {rest.length}
            </span>
            <div className="ml-auto">
              <SeeAll href="/library" />
            </div>
          </div>
          <div className="-mx-1 flex flex-1 gap-3.5 overflow-x-auto px-1 pb-1">
            {rest.map((it) => (
              <Link
                key={it.readableKey}
                href={it.readerHref ?? `/library/${it.seriesId}`}
                className="group w-[124px] shrink-0 rounded-lg"
                title={it.positionLabel ? `${it.title} · ${it.positionLabel}` : it.title}
              >
                <DashCover
                  src={it.coverUrl}
                  title={it.title}
                  contentType={it.contentType}
                  className="aspect-[2/3] w-full transition group-hover:-translate-y-0.5"
                >
                  <span className="absolute top-1.5 left-1.5">
                    <ContentTypePill type={it.contentType} variant="solid" size="xs" />
                  </span>
                  <span className="absolute inset-x-0 bottom-0 h-1 bg-sunken">
                    <span
                      data-testid="minibook-progress"
                      className="block h-full bg-primary"
                      style={{ width: `${it.pct}%` }}
                    />
                  </span>
                </DashCover>
                <div className="mt-2 truncate text-[14px] font-medium text-foreground">
                  {it.title}
                </div>
                <div className="mt-0.5 flex justify-between gap-1 font-mono text-[12px] text-muted-foreground">
                  <span className="truncate">{it.positionLabel ?? ''}</span>
                  <span className="tabular-nums">{it.pct}%</span>
                </div>
              </Link>
            ))}
            {rest.length < 3 && (
              <Link
                href="/discover"
                className="flex aspect-[2/3] w-[124px] shrink-0 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border text-center text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
              >
                <Compass className="size-5" aria-hidden />
                <span className="px-2 text-[13px] leading-snug">Find something new</span>
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
