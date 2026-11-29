import Link from 'next/link';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover } from '@/components/Cover';
import type { CalendarEntry } from '@/server/db/calendar';
import { cn } from '@/lib/utils';
import {
  formatMonthDay,
  parseYmd,
  unitLabelBesideTitle,
  unmonitoredClass,
  unmonitoredTitle,
} from './lib';

export function ComingUp({ entries }: { entries: CalendarEntry[] }): React.JSX.Element | null {
  if (entries.length === 0) return null;
  return (
    <section className="space-y-3" aria-label="Coming up">
      <h2 className="font-display text-lg font-semibold tracking-tight">Coming up</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map((e) => (
          <Link
            key={e.key}
            href={`/library/${e.seriesId}` as const}
            data-testid="coming-up-card"
            title={unmonitoredTitle(e)}
            className={cn(
              'flex gap-3 rounded-xl border border-border bg-card p-3 hover:bg-hover',
              unmonitoredClass(e),
            )}
          >
            <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded border border-border bg-muted">
              <Cover src={e.coverUrl} contentType={e.contentType} title={e.seriesTitle} alt="" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="line-clamp-2 text-[13px] font-medium leading-snug">
                {e.seriesTitle}
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {[unitLabelBesideTitle(e), formatMonthDay(parseYmd(e.date))]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              <ContentTypePill type={e.contentType} />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
