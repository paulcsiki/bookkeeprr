'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Small building blocks shared by the reader chrome (top bar, panels, rail).
 * Every colour comes from the `--reader-*` palette so the chrome follows the
 * page theme (paper / sepia / dark / OLED).
 */

/** A 40px square icon button. `on` tints it with the reader accent. */
export function ChromeIconButton({
  icon: Icon,
  label,
  onClick,
  on,
  badge,
  testId,
  fillOn = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  on?: boolean;
  badge?: boolean;
  testId?: string;
  /** Fill the glyph while `on` (the bookmark ribbon). */
  fillOn?: boolean;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={on}
      data-testid={testId}
      className={cn(
        'relative grid size-10 shrink-0 place-items-center rounded-xl transition-colors hover:bg-[var(--reader-chrome-2)]',
        on
          ? 'text-[var(--reader-accent)]'
          : 'text-[var(--reader-ink-soft)] hover:text-[var(--reader-ink)]',
      )}
    >
      <Icon className="size-[19px]" fill={on && fillOn ? 'currentColor' : 'none'} aria-hidden />
      {badge && (
        <span className="absolute right-2 top-2 size-1.5 rounded-full bg-[var(--reader-accent)]" />
      )}
    </button>
  );
}

/** Segmented radio group (theme-aware). */
export function Seg<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { v: T; l: string; icon?: LucideIcon }[];
  label: string;
}): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-1 rounded-xl bg-[var(--reader-chrome-2)] p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.v)}
            className={cn(
              'flex h-9 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium transition',
              on
                ? 'bg-[var(--reader-page)] text-[var(--reader-ink)] shadow-sm ring-1 ring-[var(--reader-line-2)]'
                : 'text-[var(--reader-ink-soft)] hover:text-[var(--reader-ink)]',
            )}
          >
            {o.icon && <o.icon className="size-4" aria-hidden />}
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

/** A titled panel section with a mono eyebrow. */
export function PanelSection({
  title,
  children,
  right,
}: {
  title: string;
  children: ReactNode;
  right?: ReactNode;
}): React.JSX.Element {
  return (
    <section className="px-5 py-4">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[var(--reader-ink-soft)]">
          {title}
        </h3>
        {right}
      </div>
      {children}
    </section>
  );
}

/** A small on/off switch. */
export function RSwitch({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        'relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors',
        on ? 'bg-[var(--reader-accent)]' : 'bg-[var(--reader-line-2)]',
      )}
    >
      <span
        className={cn(
          'absolute top-[3px] size-4 rounded-full bg-[var(--reader-page)] shadow transition-all',
          on ? 'left-[19px]' : 'left-[3px]',
        )}
      />
    </button>
  );
}

/** A 0..100 range slider flanked by two icons. */
export function RSlider({
  value,
  onChange,
  label,
  lo: Lo,
  hi: Hi,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  lo: LucideIcon;
  hi: LucideIcon;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <Lo className="size-4 shrink-0 text-[var(--reader-ink-soft)]" aria-hidden />
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="h-1.5 flex-1 cursor-pointer accent-[var(--reader-accent)]"
      />
      <Hi className="size-4 shrink-0 text-[var(--reader-ink-soft)]" aria-hidden />
    </div>
  );
}

/** The floating popover shell for the Display / Playback panels. */
export function PanelShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <div className="absolute inset-0 z-30" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-label={title}
        className="rd-popin absolute right-3 top-[72px] z-40 flex max-h-[calc(100%-150px)] w-[min(400px,calc(100%-24px))] flex-col overflow-hidden rounded-2xl border border-[var(--reader-line-2)] bg-[var(--reader-chrome)] shadow-2xl"
      >
        <div className="flex h-14 shrink-0 items-center border-b border-[var(--reader-line)] pl-5 pr-2">
          <h2 className="flex-1 font-display text-[16px] font-semibold text-[var(--reader-ink)]">
            {title}
          </h2>
          <ChromeIconButton icon={X} label={`Close ${title.toLowerCase()}`} onClick={onClose} />
        </div>
        <div className="rd-scroll min-h-0 flex-1 divide-y divide-[var(--reader-line)] overflow-y-auto">
          {children}
        </div>
      </div>
    </>
  );
}
