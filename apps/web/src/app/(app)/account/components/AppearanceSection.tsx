'use client';

import { useTheme } from 'next-themes';
import { Check, Moon, Sun, SunMoon, type LucideIcon } from 'lucide-react';
import {
  ACCENT_THEMES,
  THEME_HUES,
  THEME_LABELS,
  useMode,
  type AccentTheme,
  type Mode,
} from '@bookkeeprr/ui';
import { cn } from '@/lib/utils';
import { Card, PageHead } from './ui';

const MODES: Array<{ k: Mode; l: string; icon: LucideIcon }> = [
  { k: 'light', l: 'Light', icon: Sun },
  { k: 'dark', l: 'Dark', icon: Moon },
  { k: 'system', l: 'Match system', icon: SunMoon },
];

/** Accents that only work in one mode (Shiro is dark-only, Sumi light-only). */
const ONLY: Partial<Record<AccentTheme, 'light' | 'dark'>> = { mono: 'dark', ink: 'light' };

function resolve(mode: Mode): 'light' | 'dark' {
  if (mode !== 'system') return mode;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** A tiny app mock in the given mode, tinted with the current accent. */
function Preview({ mode }: { mode: 'light' | 'dark' }): React.JSX.Element {
  return (
    <div
      data-mode={mode === 'light' ? 'light' : undefined}
      className={cn('h-full p-3', mode === 'dark' && 'dark-stage')}
      style={{ background: 'var(--color-background)' }}
    >
      <div className="flex h-full gap-2">
        <div className="w-1/4 rounded-md border border-border bg-muted">
          <div className="m-1.5 h-2 rounded-sm bg-primary" />
          <div className="mx-1.5 h-1.5 rounded-sm bg-[var(--color-border)]" />
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <div className="h-3 w-1/2 rounded-sm bg-foreground opacity-80" />
          <div className="flex flex-1 gap-1.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex-1 rounded-md border border-border bg-card" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Account > Appearance: light/dark mode and the accent colour. */
export function AppearanceSection(): React.JSX.Element {
  const { theme, setTheme } = useTheme();
  const { mode, effectiveMode, setMode } = useMode();

  function pickMode(next: Mode): void {
    setMode(next);
    const only = ONLY[theme as AccentTheme];
    if (only !== undefined && only !== resolve(next)) setTheme('violet');
  }

  return (
    <>
      <PageHead
        title="Appearance"
        desc="Light or dark, and the accent colour. Saved in this browser."
      />
      <div className="flex flex-col gap-5">
        <Card title="Mode">
          <div role="radiogroup" aria-label="Mode" className="grid gap-3 p-5 md:grid-cols-3">
            {MODES.map((o) => {
              const on = mode === o.k;
              return (
                <button
                  key={o.k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => pickMode(o.k)}
                  className={cn(
                    'overflow-hidden rounded-2xl border text-left transition',
                    on ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-input',
                  )}
                >
                  <div className="relative h-[120px]" aria-hidden>
                    <Preview mode={o.k === 'light' ? 'light' : 'dark'} />
                    {o.k === 'system' && (
                      <div className="absolute inset-y-0 right-0 w-1/2 overflow-hidden">
                        <div className="absolute inset-y-0 right-0 w-[200%]">
                          <Preview mode="light" />
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 border-t border-border bg-card px-4 py-3">
                    <o.icon className="size-4 text-muted-foreground" aria-hidden />
                    <span className="flex-1 text-[14px] font-medium text-foreground">{o.l}</span>
                    {on && (
                      <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-3" strokeWidth={3} aria-hidden />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <Card
          title="Accent colour"
          desc="Tints buttons, links and highlights. Content-type colours never change."
        >
          <div
            role="radiogroup"
            aria-label="Accent colour"
            className="grid grid-cols-2 gap-2.5 p-5 sm:grid-cols-4"
          >
            {ACCENT_THEMES.map((t) => {
              const only = ONLY[t];
              const disabled = only !== undefined && only !== effectiveMode;
              const on = theme === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={THEME_LABELS[t]}
                  disabled={disabled}
                  title={disabled ? `${THEME_LABELS[t]} only works in ${only} mode` : undefined}
                  onClick={() => setTheme(t)}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-35',
                    on
                      ? 'border-primary bg-[var(--color-elevated)]'
                      : 'border-border hover:bg-[var(--color-hover)]',
                  )}
                >
                  <span
                    className="grid size-8 shrink-0 place-items-center rounded-full border border-border"
                    style={{ background: THEME_HUES[t] }}
                  >
                    {on && (
                      <span className="grid size-5 place-items-center rounded-full bg-card text-foreground">
                        <Check className="size-3" strokeWidth={3} aria-hidden />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium text-foreground">
                      {THEME_LABELS[t]}
                    </span>
                    <span className="block text-[11.5px] text-muted-foreground">
                      {only === 'dark'
                        ? 'Dark mode only'
                        : only === 'light'
                          ? 'Light mode only'
                          : 'Any mode'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}
