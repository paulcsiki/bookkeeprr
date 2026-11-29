'use client';

import { Check } from 'lucide-react';
import { Logo } from '@bookkeeprr/ui';
import { cn } from '@/lib/utils';

export const STEPS = [
  { title: 'Welcome', desc: 'What happens next' },
  { title: 'Your account', desc: 'The admin login' },
  { title: 'Storage', desc: 'Where files live' },
  { title: 'Downloads', desc: 'qBittorrent or Suwayomi' },
  { title: 'Launch', desc: 'Review and finish' },
] as const;

type Props = {
  step: number;
  done: ReadonlySet<number>;
  goStep: (i: number) => void;
};

/** Side step list (wide screens): done steps are clickable, future ones locked. */
export function StepRail({ step, done, goStep }: Props): React.JSX.Element {
  return (
    <aside className="hidden border-r border-border bg-[var(--color-sunken)] p-6 md:block">
      <Logo size={28} />
      <div className="mt-2 font-mono text-[11.5px] uppercase tracking-[0.14em] text-muted-foreground">
        First-time setup
      </div>
      <ol className="mt-8 flex flex-col gap-1" aria-label="Setup steps">
        {STEPS.map((s, i) => {
          const cur = i === step;
          const isDone = done.has(i) && !cur;
          const reachable = isDone || cur;
          return (
            <li key={s.title}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => goStep(i)}
                aria-current={cur ? 'step' : undefined}
                data-state={cur ? 'current' : isDone ? 'done' : 'locked'}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition',
                  cur && 'bg-[var(--color-elevated)] ring-1 ring-border',
                  isDone && 'hover:bg-[var(--color-hover)]',
                  !reachable && 'cursor-not-allowed opacity-50',
                )}
              >
                <span
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-full font-mono text-[12.5px] font-semibold',
                    cur && 'bg-primary text-primary-foreground',
                    isDone && 'bg-[var(--color-ok)] text-[var(--color-status-foreground)]',
                    !cur && !isDone && 'border border-border text-muted-foreground',
                  )}
                >
                  {isDone ? <Check className="size-4" strokeWidth={3} aria-label="Done" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      'block text-[14.5px]',
                      cur ? 'font-semibold text-foreground' : 'font-medium text-foreground/90',
                    )}
                  >
                    {s.title}
                  </span>
                  <span className="block text-[12px] text-muted-foreground">{s.desc}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

/** Compact top progress row that replaces the side list at phone width. */
export function StepProgress({ step, done, goStep }: Props): React.JSX.Element {
  return (
    <div className="border-b border-border bg-[var(--color-sunken)] px-5 py-4 md:hidden">
      <div className="flex items-center justify-between gap-3">
        <Logo size={24} />
        <span className="font-mono text-[11.5px] uppercase tracking-[0.14em] text-muted-foreground">
          {step + 1} / {STEPS.length} - {STEPS[step]!.title}
        </span>
      </div>
      {/* Each button is a 24px-tall hit area around the thin 6px bar. */}
      <div className="mt-1.5 flex gap-1.5">
        {STEPS.map((s, i) => {
          const cur = i === step;
          const isDone = done.has(i) && !cur;
          return (
            <button
              key={s.title}
              type="button"
              disabled={!isDone}
              onClick={() => goStep(i)}
              aria-label={`${s.title}${isDone ? ' (done)' : cur ? ' (current)' : ''}`}
              className="flex h-6 flex-1 items-center"
            >
              <span
                aria-hidden
                className={cn(
                  'h-1.5 w-full rounded-full',
                  cur && 'bg-primary',
                  isDone && 'bg-[var(--color-ok)]',
                  !cur && !isDone && 'bg-[var(--color-elevated-2)]',
                )}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
