'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Mono eyebrow caption above a section title. */
export const EYEBROW = 'font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground';

export type BadgeTone = 'ok' | 'info' | 'warn' | 'err' | 'primary' | 'neutral' | 'card';

const TONE: Record<BadgeTone, { bg: string; fg: string }> = {
  ok: { bg: 'var(--color-ok)', fg: 'var(--color-status-foreground)' },
  info: { bg: 'var(--color-info)', fg: 'var(--color-status-foreground)' },
  err: { bg: 'var(--color-err)', fg: 'var(--color-status-foreground)' },
  warn: { bg: 'var(--color-warn)', fg: 'var(--color-warn-foreground)' },
  primary: { bg: 'var(--color-primary)', fg: 'var(--color-primary-foreground)' },
  neutral: { bg: 'var(--color-elevated-2)', fg: 'var(--color-foreground)' },
  card: { bg: 'var(--color-card)', fg: 'var(--color-foreground)' },
};

/** Solid (never translucent) status badge. */
export function SolidBadge({
  tone,
  icon: Icon,
  children,
  title,
  className,
}: {
  tone: BadgeTone;
  icon?: LucideIcon;
  children: ReactNode;
  title?: string;
  className?: string;
}): React.JSX.Element {
  const t = TONE[tone];
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[11px] font-semibold leading-none tabular-nums',
        Icon ? 'pl-1.5' : '',
        tone === 'neutral' || tone === 'card' ? 'border border-border' : '',
        className,
      )}
      style={{ background: t.bg, color: t.fg }}
    >
      {Icon && <Icon className="size-3" strokeWidth={2.5} aria-hidden />}
      {children}
    </span>
  );
}

/** Outlined fact chip used in the hero. */
export function Chip({
  children,
  icon: Icon,
  dot,
}: {
  children: ReactNode;
  icon?: LucideIcon;
  /** CSS colour for a leading status dot. */
  dot?: string;
}): React.JSX.Element {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-[13px] font-medium text-foreground">
      {dot && <span className="size-2 rounded-full" style={{ background: dot }} aria-hidden />}
      {Icon && <Icon className="size-3.5 text-muted-foreground" aria-hidden />}
      {children}
    </span>
  );
}

/** Card in the page's right rail. */
export function RailCard({
  title,
  icon: Icon,
  action,
  children,
  testId,
}: {
  title: string;
  icon: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  testId?: string;
}): React.JSX.Element {
  return (
    <section data-testid={testId} className="rounded-2xl border border-border bg-card p-5">
      <header className="mb-4 flex items-center gap-2.5">
        <span className="grid size-7 place-items-center rounded-lg border border-border bg-elevated">
          <Icon className="size-3.5 text-muted-foreground" aria-hidden />
        </span>
        <h2 className="text-[14.5px] font-semibold text-foreground">{title}</h2>
        <div className="ml-auto">{action}</div>
      </header>
      {children}
    </section>
  );
}

/** Segmented radio control. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-[10px] border border-border bg-sunken p-[3px]"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'h-7 rounded-[7px] px-3 text-[13.5px] font-medium transition-colors',
              on
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-hover hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
