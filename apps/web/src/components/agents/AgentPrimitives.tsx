'use client';

import { useRef } from 'react';
import { AlertTriangle, Check, Copy, Eye } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/** Shared building blocks for the AI agents panels, dialogs and the consent page. */

export const PANEL =
  'flex flex-col gap-[1.1rem] rounded-xl border border-border bg-card p-5 sm:p-[1.4rem]';

export const FIELD_LABEL = 'mb-1.5 block text-xs font-medium text-muted-foreground';

export const BADGE =
  'inline-flex h-[1.35rem] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[0.6875rem] font-semibold tracking-[0.02em]';

// Solid, token-derived tints (no alpha fills): the status colour mixed into the card surface.
export const NOTICE_TONE = {
  info: 'border border-border bg-secondary text-muted-foreground',
  warn: 'border border-[color-mix(in_oklab,var(--color-warn)_30%,var(--color-card))] bg-[color-mix(in_oklab,var(--color-warn)_9%,var(--color-card))] text-warn',
  danger:
    'border border-[color-mix(in_oklab,var(--color-err)_30%,var(--color-card))] bg-[color-mix(in_oklab,var(--color-err)_9%,var(--color-card))] text-err',
} as const;

export function Notice({
  tone,
  icon,
  children,
  role,
}: {
  tone: keyof typeof NOTICE_TONE;
  icon?: React.ReactNode;
  children: React.ReactNode;
  role?: 'note' | 'alert';
}): React.JSX.Element {
  return (
    <div
      role={role}
      className={cn(
        'grid grid-cols-[1.1rem_minmax(0,1fr)] gap-2.5 rounded-md px-3.5 py-3 text-[0.8125rem] leading-snug',
        NOTICE_TONE[tone],
      )}
    >
      <span aria-hidden className="pt-px">
        {icon ?? <AlertTriangle size={15} />}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Inline text-style button used inside notices ("Retry", "Create a token"). */
export function LinkButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

export const COPY_FAILED_MESSAGE = 'Copy failed, select the text and copy it manually';

/** Inline feedback shown under a copy target when the clipboard write failed. */
export function CopyFailed(): React.JSX.Element {
  return (
    <p role="alert" className="mb-0 mt-1.5 text-[0.78rem] text-err">
      {COPY_FAILED_MESSAGE}
    </p>
  );
}

export function CopyIconButton({
  done,
  label,
  onClick,
  className,
}: {
  done: boolean;
  label: string;
  onClick: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={done ? 'Copied' : label}
      onClick={onClick}
      className={cn('size-8 text-muted-foreground', className)}
    >
      {done ? <Check className="text-ok" /> : <Copy />}
    </Button>
  );
}

/** A mono block with a copy button; `prompt` prefixes a non-copied `$ `. */
export function CodeBlock({
  text,
  prompt,
  done,
  failed,
  copyLabel,
  onCopy,
  className,
}: {
  text: string;
  prompt?: boolean;
  done: boolean;
  failed?: boolean;
  copyLabel: string;
  onCopy: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <div>
      <div className="relative">
        <code
          className={cn(
            'block whitespace-pre-wrap break-all rounded-md border border-border bg-background py-[0.7rem] pl-[0.85rem] pr-11 font-mono text-[0.78rem] leading-[1.55] text-foreground',
            className,
          )}
        >
          {prompt && <span className="select-none text-muted-foreground">$ </span>}
          <span>{text}</span>
        </code>
        <CopyIconButton
          done={done}
          label={copyLabel}
          onClick={onCopy}
          className="absolute right-1 top-1"
        />
      </div>
      {failed && <CopyFailed />}
    </div>
  );
}

const PREV_KEYS = new Set(['ArrowLeft', 'ArrowUp']);
const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown']);

/**
 * Roving tab stop + arrow-key selection for a role=radiogroup: only the
 * checked radio is tabbable, arrows move (and select) the next enabled one,
 * wrapping around.
 */
export function useRovingRadio<T>(
  values: readonly T[],
  value: T,
  onChange: (v: T) => void,
  isDisabled: (v: T) => boolean = () => false,
): (v: T) => {
  ref: (el: HTMLButtonElement | null) => void;
  tabIndex: number;
  onKeyDown: (e: React.KeyboardEvent) => void;
} {
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const enabled = values.filter((v) => !isDisabled(v));
  const tabStop = enabled.includes(value) ? value : enabled[0];

  return (v: T) => ({
    ref: (el) => {
      if (el) refs.current.set(v, el);
      else refs.current.delete(v);
    },
    tabIndex: v === tabStop ? 0 : -1,
    onKeyDown: (e) => {
      const step = PREV_KEYS.has(e.key) ? -1 : NEXT_KEYS.has(e.key) ? 1 : 0;
      if (step === 0 || enabled.length === 0) return;
      e.preventDefault();
      const i = enabled.indexOf(v);
      const next = enabled[(i + step + enabled.length) % enabled.length]!;
      onChange(next);
      refs.current.get(next)?.focus();
    },
  });
}

/** Segmented single-choice control (role=radiogroup). */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{
    value: T;
    label: React.ReactNode;
    disabled?: boolean;
    describedBy?: string;
  }>;
  onChange: (v: T) => void;
  className?: string;
}): React.JSX.Element {
  const roving = useRovingRadio(
    options.map((o) => o.value),
    value,
    onChange,
    (v) => options.find((o) => o.value === v)?.disabled === true,
  );
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        'grid auto-cols-fr grid-flow-col gap-1 rounded-lg border border-border bg-secondary p-1',
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={String(o.value)}
          {...roving(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-describedby={o.describedBy}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            value === o.value
              ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type AgentAccess = 'full' | 'read';

/** The agent access level as a solid badge: "Full access" or "Read-only" (with an eye). */
export function AccessBadge({ access }: { access: AgentAccess }): React.JSX.Element {
  return access === 'full' ? (
    <span className={cn(BADGE, 'bg-primary text-primary-foreground')}>Full access</span>
  ) : (
    <span className={cn(BADGE, 'border border-border bg-secondary text-foreground')}>
      <Eye size={11} aria-hidden />
      Read-only
    </span>
  );
}

export const FULL_ACCESS_COPY =
  'Search, add and grab titles, manage downloads and change settings. Anything you can do, including deleting.';
export const READ_ONLY_COPY =
  "Look things up and answer questions. It can't change, add or delete anything.";

/** The warning shown while Full access is selected; admin settings only apply to admins. */
export function FullAccessWarning({ role }: { role: string }): React.JSX.Element {
  return (
    <Notice tone="warn" role="note">
      {role === 'admin'
        ? 'Includes deleting series and files, and admin settings like users and sign-in. Only approve agents you trust.'
        : 'Includes deleting series and files. Only approve agents you trust.'}
    </Notice>
  );
}

/** A radio card for one access level (title + description). */
function AccessCard({
  checked,
  disabled,
  onSelect,
  title,
  copy,
  ref,
  tabIndex,
  onKeyDown,
}: {
  checked: boolean;
  disabled: boolean;
  onSelect: () => void;
  title: React.ReactNode;
  copy: string;
  ref: (el: HTMLButtonElement | null) => void;
  tabIndex: number;
  onKeyDown: (e: React.KeyboardEvent) => void;
}): React.JSX.Element {
  return (
    <button
      ref={ref}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'grid w-full grid-cols-[1.25rem_1fr] items-start gap-3 rounded-md border px-4 py-3.5 text-left transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55',
        checked
          ? 'border-primary bg-[color-mix(in_oklab,var(--color-primary)_10%,var(--color-card))]'
          : 'border-border bg-card hover:bg-secondary',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'mt-0.5 grid size-[1.1rem] place-items-center rounded-full border-[1.5px]',
          checked ? 'border-primary' : 'border-muted-foreground',
        )}
      >
        {checked && <span className="size-2 rounded-full bg-primary" />}
      </span>
      <span>
        <span className="flex items-center gap-2 text-[0.9rem] font-semibold text-foreground">
          {title}
        </span>
        <span className="mt-1 block text-[0.8125rem] leading-snug text-muted-foreground">
          {copy}
        </span>
      </span>
    </button>
  );
}

/**
 * The access-level radio cards (roving focus, arrow keys). `order` sets which
 * card comes first; `fullExtra` is appended to the Full access title.
 */
export function AccessChoices({
  value,
  onChange,
  disabled,
  order,
  fullExtra,
}: {
  value: AgentAccess;
  onChange: (v: AgentAccess) => void;
  disabled: boolean;
  order: readonly [AgentAccess, AgentAccess];
  fullExtra?: React.ReactNode;
}): React.JSX.Element {
  const roving = useRovingRadio(order, value, onChange, () => disabled);
  return (
    <div role="radiogroup" aria-label="Access" className="flex flex-col gap-2">
      {order.map((v) => (
        <AccessCard
          key={v}
          {...roving(v)}
          checked={value === v}
          disabled={disabled}
          onSelect={() => onChange(v)}
          title={
            v === 'full' ? (
              <>Full access{fullExtra !== undefined && <> {fullExtra}</>}</>
            ) : (
              <>
                Read-only <Eye size={14} className="text-muted-foreground" aria-hidden />
              </>
            )
          }
          copy={v === 'full' ? FULL_ACCESS_COPY : READ_ONLY_COPY}
        />
      ))}
    </div>
  );
}
