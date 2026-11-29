import Link from 'next/link';
import { ArrowDown, ArrowUp, type LucideIcon } from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { Cover } from '@/components/Cover';
import { cn } from '@/lib/utils';

/**
 * Dashboard-local chrome shared by the widgets (the Profile page keeps the
 * older `Card` / `CardHead` / `StatTile` primitives, so these live here).
 */

/** Button looks for anchors and buttons (primary / outline / ghost). */
export const BTN = {
  base: 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium transition-colors',
  md: 'h-9 px-3.5 text-[13.5px]',
  sm: 'h-8 px-3 text-[13px]',
  primary: 'bg-primary text-primary-foreground hover:opacity-90',
  outline: 'border border-border bg-elevated text-foreground hover:bg-hover',
  ghost: 'text-muted-foreground hover:bg-hover hover:text-foreground',
} as const;

/** The widget shell: card surface that fills its row cell as a flex column. */
export function WidgetCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <section
      className={cn('flex h-full flex-col rounded-2xl border border-border bg-card p-5', className)}
    >
      {children}
    </section>
  );
}

/** Widget header: icon tile, sentence-case title, optional mono note, action. */
export function WidgetHead({
  icon: Icon,
  title,
  sub,
  action,
  iconColorVar,
}: {
  icon: LucideIcon;
  title: string;
  sub?: string;
  action?: React.ReactNode;
  /** Token (without `var()`) tinting the icon, e.g. `--color-rank-gold`. */
  iconColorVar?: string;
}): React.JSX.Element {
  return (
    <header className="mb-4 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-elevated">
        <Icon
          className="size-3.5"
          style={{ color: iconColorVar ? `var(${iconColorVar})` : 'var(--color-muted-foreground)' }}
          aria-hidden
        />
      </span>
      <h2 className="text-[15px] font-semibold tracking-[-0.005em] text-foreground">{title}</h2>
      {sub && (
        <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
          {sub}
        </span>
      )}
      {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
    </header>
  );
}

/** "See all →" style header link. */
export function SeeAll({
  href,
  label = 'See all',
}: {
  href: string;
  label?: string;
}): React.JSX.Element {
  return (
    <Link
      href={href}
      className="rounded-md px-1.5 py-1 text-[13px] font-medium text-primary transition-colors hover:bg-hover"
    >
      {label} →
    </Link>
  );
}

/** Solid period-over-period delta pill (ok fill when up, err fill when down). */
export function Delta({ value }: { value: number }): React.JSX.Element {
  const up = value >= 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span
      data-testid="delta"
      className="inline-flex h-[18px] shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full pr-1.5 pl-1 font-mono text-[11px] font-semibold leading-none tabular-nums"
      style={{
        background: up ? 'var(--color-ok)' : 'var(--color-err)',
        color: 'var(--color-status-foreground)',
      }}
    >
      <Icon className="size-3" strokeWidth={2.5} aria-hidden />
      {Math.abs(value)}%
    </span>
  );
}

export type StatTileSpec = {
  label: string;
  value: React.ReactNode;
  unit?: string;
  icon?: LucideIcon;
  /** Token (without `var()`) for the value + icon, e.g. `--color-warn`. */
  accentVar?: string;
  /** Signed percentage; renders a solid Delta pill + `deltaNote`. */
  delta?: number;
  deltaNote?: string;
  /** Muted footnote shown in the delta row when there is no delta. */
  hint?: string;
};

/**
 * A joined strip of stat tiles (shared border, hairline dividers). Every tile
 * has the same three rows - eyebrow, value + unit on one baseline, and a
 * fixed-height delta row - so numbers and labels line up across the strip
 * whether or not a tile carries a delta. 2-up on a narrow card, 4-up once the
 * card is wide (container query).
 */
export function StatStrip({
  tiles,
  muted = false,
}: {
  tiles: StatTileSpec[];
  /** Grey every value (an empty period). Accent tiles keep their accent. */
  muted?: boolean;
}): React.JSX.Element {
  return (
    <div className="@container">
      <div
        data-testid="stat-strip"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border @xl:grid-cols-4"
      >
        {tiles.map((t) => {
          const color = t.accentVar
            ? `var(${t.accentVar})`
            : muted
              ? 'var(--color-muted-foreground)'
              : undefined;
          return (
            <div key={t.label} data-testid="stat-tile" className="min-w-0 bg-elevated px-4 py-3.5">
              <div className="flex h-4 min-w-0 items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                {t.icon && (
                  <t.icon
                    className="size-3 shrink-0"
                    style={t.accentVar ? { color: `var(${t.accentVar})` } : undefined}
                    aria-hidden
                  />
                )}
                <span className="truncate">{t.label}</span>
              </div>
              <div className="mt-2 flex h-8 min-w-0 items-baseline gap-1.5">
                <span
                  className="font-display text-[30px] font-semibold leading-none tracking-[-0.03em] tabular-nums"
                  style={color ? { color } : undefined}
                >
                  {t.value}
                </span>
                {t.unit && (
                  <span className="min-w-0 truncate font-mono text-[12px] text-muted-foreground">
                    {t.unit}
                  </span>
                )}
              </div>
              <div
                data-testid="stat-delta-row"
                className="mt-2 flex h-[18px] min-w-0 items-center gap-1.5"
              >
                {t.delta !== undefined ? (
                  <>
                    <Delta value={t.delta} />
                    {t.deltaNote && (
                      <span className="min-w-0 truncate font-mono text-[11px] leading-none text-muted-foreground">
                        {t.deltaNote}
                      </span>
                    )}
                  </>
                ) : t.hint ? (
                  <span className="truncate font-mono text-[11px] leading-none text-muted-foreground">
                    {t.hint}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A sized cover frame for the dashboard: wraps the shared `<Cover>` (whose
 * unlayered `.cv` sizing beats utilities) in a sized box, using the icon
 * fallback (centred image-off icon, title when wide enough).
 */
export function DashCover({
  src,
  title,
  contentType,
  className,
  rounded = 'rounded-lg',
  children,
}: {
  src: string | null | undefined;
  title: string;
  contentType: ContentType;
  /** Sizing classes, e.g. `aspect-[2/3] w-[40px]`. */
  className?: string;
  rounded?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={cn('relative shrink-0 overflow-hidden border border-border', rounded, className)}
    >
      <Cover src={src} title={title} contentType={contentType} alt="" hideType fallback="icon" />
      {children}
    </div>
  );
}
