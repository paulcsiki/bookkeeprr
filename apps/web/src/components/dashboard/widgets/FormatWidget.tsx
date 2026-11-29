import { Grid3x3 } from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { CONTENT_TYPE_VAR } from '@bookkeeprr/ui';
import { fmtMins, PERIOD_NOTE } from '@/components/dashboard';
import { cn } from '@/lib/utils';
import { WidgetCard, WidgetHead } from './parts';
import type { FormatMixView } from '../../../app/(app)/dashboard/data';
import type { StatsPeriod } from '@/server/db/reading-stats-agg';

const TYPE_ORDER: ContentType[] = ['manga', 'comic', 'light_novel', 'ebook', 'audiobook'];

/** Full names for the per-format list (the pill labels are abbreviated). */
const FORMAT_LABEL: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  light_novel: 'Light novels',
  ebook: 'eBooks',
  audiobook: 'Audiobooks',
};

function minsLabel(min: number): string {
  const f = fmtMins(min);
  return f.u ? `${f.v}${f.u}` : f.v;
}

type Props = { format: FormatMixView; period: StatsPeriod };

/**
 * By format: total reading time, a stacked bar split by content type, and a
 * per-type list (time + share), largest first. An empty period keeps the
 * footprint with a grey total, an empty track and dimmed rows.
 */
export function FormatWidget({ format, period }: Props): React.JSX.Element {
  const mix = format.byType;
  const typed = TYPE_ORDER.reduce((s, t) => s + (mix[t] ?? 0), 0);
  // Minutes the stats could not tie to a content type still count towards the
  // total, shown as their own "Other" share.
  const other = Math.max(0, format.totalMinutes - typed);
  const total = typed + other;
  const empty = total <= 0;
  const otherPct = empty ? 0 : Math.round((other / total) * 100);
  const t = fmtMins(total);
  const sorted = [...TYPE_ORDER].sort((a, b) => (mix[b] ?? 0) - (mix[a] ?? 0));
  const used = TYPE_ORDER.filter((x) => (mix[x] ?? 0) > 0).length;

  return (
    <WidgetCard>
      <WidgetHead icon={Grid3x3} title="By format" sub={PERIOD_NOTE[period]} />
      <div className="flex items-baseline gap-2">
        <span
          className={cn(
            'font-display text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums',
            empty && 'text-muted-foreground',
          )}
        >
          {t.v}
        </span>
        {t.u && <span className="font-mono text-[12.5px] text-muted-foreground">{t.u}</span>}
        <span className="ml-auto font-mono text-[12px] text-muted-foreground">
          {empty ? 'no sessions' : `across ${used} format${used === 1 ? '' : 's'}`}
        </span>
      </div>
      <div
        data-testid="format-bar"
        className="mt-3 flex h-2.5 gap-[3px] overflow-hidden rounded-full bg-muted"
      >
        {!empty &&
          sorted
            .filter((x) => (mix[x] ?? 0) > 0)
            .map((x) => (
              <div
                key={x}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{
                  width: `${((mix[x] ?? 0) / total) * 100}%`,
                  background: `var(${CONTENT_TYPE_VAR[x]})`,
                }}
              />
            ))}
        {other > 0 && (
          <div
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${(other / total) * 100}%`,
              background: 'var(--color-muted-foreground)',
            }}
          />
        )}
      </div>
      <ul className="mt-4 flex flex-1 flex-col">
        {sorted.map((x) => {
          const v = mix[x] ?? 0;
          const pct = empty ? 0 : Math.round((v / total) * 100);
          return (
            <li
              key={x}
              className={cn(
                'grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-3 border-t border-border py-2 first:border-t-0',
                !v && 'opacity-55',
              )}
            >
              <span
                className="size-2.5 rounded-[3px]"
                style={{ background: `var(${CONTENT_TYPE_VAR[x]})` }}
                aria-hidden
              />
              <span className="text-[14px] text-foreground">{FORMAT_LABEL[x]}</span>
              <span className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
                {v ? minsLabel(v) : '-'}
              </span>
              <span className="text-right font-mono text-[13px] font-medium tabular-nums text-foreground">
                {pct}%
              </span>
            </li>
          );
        })}
        {other > 0 && (
          <li className="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-3 border-t border-border py-2">
            <span
              className="size-2.5 rounded-[3px]"
              style={{ background: 'var(--color-muted-foreground)' }}
              aria-hidden
            />
            <span className="text-[14px] text-foreground">Other</span>
            <span className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
              {minsLabel(other)}
            </span>
            <span className="text-right font-mono text-[13px] font-medium tabular-nums text-foreground">
              {otherPct}%
            </span>
          </li>
        )}
      </ul>
      {empty && (
        <div className="mt-2 text-center font-mono text-[12px] text-muted-foreground">
          Nothing to break down yet {PERIOD_NOTE[period]}.
        </div>
      )}
    </WidgetCard>
  );
}
