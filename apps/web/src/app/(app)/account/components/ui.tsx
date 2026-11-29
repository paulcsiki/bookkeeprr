'use client';

import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/**
 * Building blocks for the Account pages (MagicPath account design): page
 * header, card sections with setting rows, solid status pills, a sticky
 * unsaved-changes bar and the modal shell. Tokens only.
 */

export const inputCls =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-[var(--color-sunken)] px-3 text-[14px] text-foreground outline-none transition placeholder:text-muted-foreground/60 focus:border-primary disabled:opacity-50';

export function PageHead({
  title,
  desc,
  actions,
}: {
  title: string;
  desc: React.ReactNode;
  actions?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-[760px]">
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-0.02em] text-foreground">
          {title}
        </h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{desc}</p>
      </div>
      {actions !== undefined && (
        <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export function Card({
  title,
  desc,
  icon: Icon,
  right,
  children,
  tone,
  id,
  testId,
}: {
  title: string;
  desc?: React.ReactNode;
  icon?: LucideIcon;
  right?: React.ReactNode;
  children?: React.ReactNode;
  tone?: 'danger';
  id?: string;
  testId?: string;
}): React.JSX.Element {
  const danger = tone === 'danger';
  return (
    <section
      id={id}
      data-testid={testId}
      aria-label={title}
      className={cn(
        'scroll-mt-24 overflow-hidden rounded-2xl border bg-card',
        danger ? 'border-[var(--color-err)]' : 'border-border',
      )}
    >
      <header
        className={cn(
          'flex flex-wrap items-center gap-3 px-5 py-4',
          children !== undefined && 'border-b border-border',
        )}
      >
        {Icon !== undefined && (
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-[var(--color-elevated)] text-muted-foreground">
            <Icon className="size-[18px]" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              'text-[15.5px] font-semibold',
              danger ? 'text-[var(--color-err)]' : 'text-foreground',
            )}
          >
            {title}
          </h2>
          {desc !== undefined && (
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{desc}</p>
          )}
        </div>
        {right !== undefined && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </header>
      {children !== undefined && <div className="divide-y divide-border">{children}</div>}
    </section>
  );
}

/** A setting row: label + help on the left, control on the right (stacks on narrow screens). */
export function Row({
  label,
  help,
  children,
  htmlFor,
}: {
  label: React.ReactNode;
  help?: React.ReactNode;
  children: React.ReactNode;
  htmlFor?: string;
}): React.JSX.Element {
  return (
    <div className="grid items-center gap-x-8 gap-y-2 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-[14px] font-medium text-foreground">
          {label}
        </label>
        {help !== undefined && (
          <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{help}</div>
        )}
      </div>
      <div className="min-w-0 md:w-full md:justify-self-end">{children}</div>
    </div>
  );
}

export type PillTone = 'ok' | 'warn' | 'err' | 'muted' | 'primary';

const PILL_TONES: Record<PillTone, string> = {
  ok: 'bg-[var(--color-ok)] text-[var(--color-status-foreground)]',
  warn: 'bg-[var(--color-warn)] text-[var(--color-warn-foreground)]',
  err: 'bg-[var(--color-err)] text-white',
  primary: 'bg-primary text-primary-foreground',
  muted: 'bg-[var(--color-elevated-2)] text-foreground',
};

/** Solid status pill (never translucent). */
export function Pill({
  tone,
  children,
  icon: Icon,
}: {
  tone: PillTone;
  children: React.ReactNode;
  icon?: LucideIcon;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[11px] font-semibold leading-none',
        PILL_TONES[tone],
      )}
    >
      {Icon !== undefined && <Icon className="size-3" strokeWidth={2.5} aria-hidden />}
      {children}
    </span>
  );
}

/** Solid destructive button (err background). */
export function DangerButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--color-err)] px-3.5 text-[13px] font-semibold text-white transition hover:brightness-110 disabled:opacity-40',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Sticky unsaved-changes bar. Renders nothing while the draft is clean. */
export function SaveBar({
  dirty,
  saving,
  error,
  onDiscard,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  error?: string | null;
  onDiscard: () => void;
  onSave: () => void;
}): React.JSX.Element | null {
  if (!dirty) return null;
  const hasError = error !== null && error !== undefined;
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-popover p-3 pl-5 shadow-2xl"
    >
      <span
        aria-hidden
        className={cn(
          'size-2 rounded-full',
          hasError ? 'bg-[var(--color-err)]' : 'bg-[var(--color-warn)]',
        )}
      />
      <span className="min-w-0 flex-1 text-[14px] text-foreground">
        {hasError ? error : 'You have unsaved changes'}
      </span>
      <button
        type="button"
        onClick={onDiscard}
        disabled={saving}
        className="h-9 rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground"
      >
        Discard
      </button>
      <button
        type="button"
        disabled={saving || hasError}
        onClick={onSave}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-40"
      >
        {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {saving ? 'Saving...' : 'Save changes'}
      </button>
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'relative h-6 w-[42px] shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        on ? 'border-primary bg-primary' : 'border-border bg-[var(--color-elevated-2)]',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-[3px] size-4 rounded-full shadow transition-all',
          on ? 'left-[21px] bg-primary-foreground' : 'left-[3px] bg-muted-foreground',
        )}
      />
    </button>
  );
}

/** Password input with a show/hide button. */
export function PwField({
  id,
  label,
  value,
  onChange,
  invalid,
  autoComplete,
  autoFocus,
  onEnter,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  autoComplete?: string;
  autoFocus?: boolean;
  onEnter?: () => void;
}): React.JSX.Element {
  const [show, setShow] = useState(false);
  return (
    <div
      className={cn(
        'flex h-10 items-center rounded-lg border bg-[var(--color-sunken)] pl-3 pr-1 focus-within:border-primary',
        invalid === true ? 'border-[var(--color-err)]' : 'border-input',
      )}
    >
      <input
        id={id}
        type={show ? 'text' : 'password'}
        aria-label={label}
        aria-invalid={invalid === true ? true : undefined}
        value={value}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter !== undefined) onEnter();
        }}
        className="min-w-0 flex-1 bg-transparent font-mono text-[13.5px] text-foreground outline-none"
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

export function FieldError({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="mt-1 text-[12px] text-[var(--color-err)]">{children}</div>;
}

/** Modal with the account look: icon chip header, body, elevated footer. */
export function Modal({
  open,
  onOpenChange,
  icon: Icon,
  tone,
  title,
  sub,
  width = 480,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: LucideIcon;
  tone?: 'danger';
  title: string;
  sub?: React.ReactNode;
  width?: number;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[88vh] flex-col gap-0 overflow-hidden rounded-2xl border-border bg-card p-0"
        style={{ maxWidth: width }}
      >
        <div className="flex items-start gap-3.5 border-b border-border px-5 pb-4 pr-12 pt-5">
          <span
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-xl',
              tone === 'danger'
                ? 'bg-[var(--color-err)] text-white'
                : 'bg-primary text-primary-foreground',
            )}
          >
            <Icon className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="font-display text-[19px] font-semibold leading-tight text-foreground">
              {title}
            </DialogTitle>
            {sub !== undefined ? (
              <DialogDescription asChild>
                <div className="mt-1 text-[13.5px] text-muted-foreground">{sub}</div>
              </DialogDescription>
            ) : (
              <DialogDescription className="sr-only">{title}</DialogDescription>
            )}
          </div>
        </div>
        {children !== undefined && <div className="overflow-y-auto px-5 py-5">{children}</div>}
        {footer !== undefined && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-[var(--color-elevated)] px-5 py-3">
            {footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Small ghost / secondary / primary buttons used in modal footers and cards. */
export function Btn({
  variant = 'secondary',
  icon: Icon,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost';
  icon?: LucideIcon;
}): React.JSX.Element {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-[13.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
        variant === 'primary' &&
          'bg-primary font-semibold text-primary-foreground hover:brightness-110',
        variant === 'secondary' &&
          'border border-border bg-[var(--color-elevated)] text-foreground hover:bg-[var(--color-hover)]',
        variant === 'ghost' &&
          'text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground',
        className,
      )}
    >
      {Icon !== undefined && <Icon className="size-4 shrink-0" aria-hidden />}
      {children}
    </button>
  );
}
