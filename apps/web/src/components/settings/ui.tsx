'use client';

/**
 * Shared settings primitives: page head, cards, rows, toggles, segmented
 * controls, inputs, secrets, chips, connection status, test button and the
 * sticky save bar. Every settings page builds on these so the pages read as
 * one system. Tokens only (see the design system skill).
 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Check,
  ChevronDown,
  CircleCheck,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Minus,
  Pencil,
  Plus,
  Undo2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUnsavedChanges } from '@/components/hooks/useUnsavedChanges';
import { cn } from '@/lib/utils';

export const inputCls =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-sunken px-3 text-[14px] text-foreground outline-none transition placeholder:text-muted-foreground/60 focus:border-primary disabled:opacity-50';

/** Page header: display title, lede and an optional actions cluster. */
export function PageHead({
  title,
  desc,
  actions,
}: {
  title: ReactNode;
  desc?: ReactNode;
  actions?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-[760px]">
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-0.02em]">
          {title}
        </h1>
        {desc && (
          <div className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{desc}</div>
        )}
      </div>
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Stack of cards with the standard gap. */
export function Cards({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="flex flex-col gap-5">{children}</div>;
}

/** Card section: header row (icon, title, description, right slot) + stacked rows. */
export function SettingsCard({
  title,
  desc,
  icon: Icon,
  right,
  children,
  tone,
  id,
}: {
  title: ReactNode;
  desc?: ReactNode;
  icon?: LucideIcon;
  right?: ReactNode;
  children?: ReactNode;
  tone?: 'danger';
  id?: string;
}): React.JSX.Element {
  return (
    <section
      id={id}
      className={cn(
        'scroll-mt-6 overflow-hidden rounded-2xl border bg-card',
        tone === 'danger' ? 'border-err/50' : 'border-border',
      )}
    >
      <header
        className={cn(
          'flex flex-wrap items-center gap-3 px-5 py-4',
          children ? 'border-b border-border' : '',
        )}
      >
        {Icon && (
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-elevated text-muted-foreground">
            <Icon className="size-[18px]" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              'text-[15.5px] font-semibold',
              tone === 'danger' ? 'text-err' : 'text-foreground',
            )}
          >
            {title}
          </h2>
          {desc && (
            <div className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{desc}</div>
          )}
        </div>
        {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </header>
      {children && <div className="divide-y divide-border">{children}</div>}
    </section>
  );
}

/** Padded free-form block inside a card (lists, tables, test buttons). */
export function CardBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return <div className={cn('px-5 py-4', className)}>{children}</div>;
}

/** A setting row. `stack` puts the control under the label (long inputs). */
export function Row({
  label,
  help,
  children,
  stack,
  htmlFor,
}: {
  label: ReactNode;
  help?: ReactNode;
  children: ReactNode;
  stack?: boolean;
  htmlFor?: string;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'px-5 py-4',
        !stack && 'grid items-center gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_minmax(0,440px)]',
      )}
    >
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-[14px] font-medium text-foreground">
            {label}
          </label>
        ) : (
          <div className="text-[14px] font-medium text-foreground">{label}</div>
        )}
        {help && (
          <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{help}</div>
        )}
      </div>
      <div className={cn('min-w-0', stack ? 'mt-2.5' : 'md:w-full md:justify-self-end')}>
        {children}
      </div>
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled,
  id,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}): React.JSX.Element {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'relative h-6 w-[42px] shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        on ? 'border-primary bg-primary' : 'border-border bg-elevated-2',
      )}
    >
      <span
        className={cn(
          'absolute top-[3px] size-4 rounded-full shadow transition-all',
          on ? 'left-[21px] bg-primary-foreground' : 'left-[3px] bg-muted-foreground',
        )}
      />
    </button>
  );
}

/** Toggle aligned to the end of a row. */
export function ToggleEnd(p: Parameters<typeof Toggle>[0]): React.JSX.Element {
  return (
    <div className="flex md:justify-end">
      <Toggle {...p} />
    </div>
  );
}

export type SegOption<T extends string> = { v: T; l: ReactNode; disabled?: boolean; hint?: string };

/** Segmented control (radiogroup). */
export function Seg<T extends string>({
  value,
  onChange,
  options,
  label,
  full,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegOption<T>[];
  label: string;
  full?: boolean;
}): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        full ? 'grid w-full' : 'inline-grid max-w-full',
        'rounded-xl border border-border bg-sunken p-[3px]',
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, auto))` }}
    >
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={o.disabled}
            title={o.hint}
            onClick={() => onChange(o.v)}
            className={cn(
              'h-8 whitespace-nowrap rounded-[9px] px-3 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35',
              on
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

/** Segmented control aligned to the end of a row. */
export function SegEnd<T extends string>(p: Parameters<typeof Seg<T>>[0]): React.JSX.Element {
  return (
    <div className="flex md:justify-end">
      <Seg {...p} />
    </div>
  );
}

export function TextIn({
  value,
  onChange,
  placeholder,
  mono,
  invalid,
  id,
  type = 'text',
  label,
  disabled,
  autoComplete,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  invalid?: boolean;
  id?: string;
  type?: string;
  label?: string;
  disabled?: boolean;
  autoComplete?: string;
}): React.JSX.Element {
  return (
    <input
      id={id}
      type={type}
      value={value}
      aria-label={label}
      disabled={disabled}
      autoComplete={autoComplete}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-invalid={invalid || undefined}
      className={cn(inputCls, mono && 'font-mono text-[13px]', invalid && '!border-err')}
    />
  );
}

/**
 * Number stepper with an optional unit. Typing is free (empty, a lone "-",
 * a value outside the range): the field keeps what was typed and shows an
 * inline error, while the parent only ever receives an in-range number
 * (out-of-range input is clamped). On blur the field shows the clamped value.
 */
export function NumIn({
  value,
  onChange,
  unit,
  min = 0,
  max = 1_000_000,
  step = 1,
  label,
  id,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  id?: string;
  disabled?: boolean;
}): React.JSX.Element {
  const clamp = (n: number): number => Math.min(max, Math.max(min, n));
  const shown = Number.isFinite(value) ? String(value) : '';
  const [draft, setDraft] = useState(shown);
  const [focused, setFocused] = useState(false);
  const errId = useId();

  const parsed = draft.trim() === '' || draft.trim() === '-' ? null : Number(draft);
  const error =
    parsed === null
      ? null
      : Number.isNaN(parsed)
        ? 'Enter a number'
        : parsed < min
          ? `Must be at least ${min}`
          : parsed > max
            ? `Must be at most ${max}`
            : null;

  return (
    <div className="md:ml-auto md:w-[220px]">
      <div
        className={cn(
          'flex h-10 items-center rounded-lg border border-input bg-sunken focus-within:border-primary',
          error && 'border-err focus-within:border-err',
          disabled && 'opacity-50',
        )}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={`Decrease ${label}`}
          onClick={() => onChange(clamp(value - step))}
          className="grid h-full w-9 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
        >
          <Minus className="size-3.5" aria-hidden />
        </button>
        <input
          id={id}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          inputMode="decimal"
          disabled={disabled}
          value={focused ? draft : shown}
          onFocus={() => {
            setDraft(shown);
            setFocused(true);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            const t = raw.trim();
            if (t === '' || t === '-') return;
            const n = Number(t);
            if (!Number.isNaN(n)) onChange(clamp(n));
          }}
          onBlur={() => {
            setFocused(false);
            setDraft(shown);
          }}
          className="w-full min-w-0 bg-transparent text-center font-mono text-[14px] tabular-nums text-foreground outline-none"
        />
        {unit && (
          <span className="shrink-0 pr-1 font-mono text-[12px] text-muted-foreground">{unit}</span>
        )}
        <button
          type="button"
          disabled={disabled}
          aria-label={`Increase ${label}`}
          onClick={() => onChange(clamp(value + step))}
          className="grid h-full w-9 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
        >
          <Plus className="size-3.5" aria-hidden />
        </button>
      </div>
      {focused && error && (
        <p id={errId} className="mt-1 text-right text-[12px] text-err">
          {error}
        </p>
      )}
    </div>
  );
}

/** Native select styled as a settings input. */
export function SelectIn({
  value,
  onChange,
  options,
  label,
  id,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { v: string; l: string }[];
  label: string;
  id?: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <div className="relative">
      <select
        id={id}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn(inputCls, 'appearance-none pr-9')}
      >
        {options.map((o) => (
          <option key={o.v} value={o.v}>
            {o.l}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </div>
  );
}

/**
 * Secret value field. A stored secret is never sent back to the browser: the
 * field says "Saved on the server" and offers Replace. Replacing opens an input whose value
 * is the new secret (empty = keep the stored one); Cancel drops it. When
 * `onRemove` is given, "Remove stored value" marks it for removal on save.
 */
export function Secret({
  stored,
  value,
  onChange,
  label,
  placeholder,
  help,
  id,
  removed,
  onRemove,
}: {
  stored: boolean;
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  help?: ReactNode;
  id?: string;
  removed?: boolean;
  onRemove?: (remove: boolean) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState(false);
  // A save clears the draft value: fold the field back to "Saved on the server".
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current !== '' && value === '') setOpen(false);
    prev.current = value;
  }, [value]);

  if (removed) {
    return (
      <div className="flex h-10 items-center gap-2.5 rounded-lg border border-dashed border-err/60 bg-sunken pl-3 pr-1">
        <X className="size-4 shrink-0 text-err" aria-hidden />
        <span className="min-w-0 flex-1 text-[13.5px] text-err">Removed when you save</span>
        <button
          type="button"
          onClick={() => onRemove?.(false)}
          className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          <Undo2 className="size-3.5" aria-hidden /> Undo
        </button>
      </div>
    );
  }

  if (stored && !open && value === '') {
    return (
      <div>
        <div className="flex h-10 items-center gap-2.5 rounded-lg border border-input bg-sunken pl-3 pr-1">
          <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13.5px] font-medium text-ok">
            <Check className="size-4 shrink-0" strokeWidth={2.5} aria-hidden /> Saved on the server
          </span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`Replace ${label}`}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            <Pencil className="size-3.5" aria-hidden /> Replace
          </button>
        </div>
        {(help || onRemove) && (
          <div className="mt-1.5 flex items-center gap-2 text-[12px] text-muted-foreground">
            {help}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(true)}
                className="ml-auto font-medium hover:text-err"
              >
                Remove stored value
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="flex h-10 items-center gap-1 rounded-lg border border-input bg-sunken pl-3 pr-1 focus-within:border-primary">
        <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          id={id}
          autoFocus={stored && open}
          type={show ? 'text' : 'password'}
          aria-label={label}
          autoComplete="new-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            placeholder ?? (stored ? `New ${label.toLowerCase()}` : `Paste ${label.toLowerCase()}`)
          }
          className="min-w-0 flex-1 bg-transparent px-1.5 font-mono text-[13px] text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground/60"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Hide value' : 'Show value'}
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          {show ? (
            <EyeOff className="size-4" aria-hidden />
          ) : (
            <Eye className="size-4" aria-hidden />
          )}
        </button>
        {stored && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onChange('');
            }}
            className="h-8 rounded-md px-2.5 text-[12.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            Cancel
          </button>
        )}
      </div>
      <div className="mt-1.5 text-[12px] text-muted-foreground">
        {stored ? 'The current value stays until you save a new one.' : (help ?? 'Not set.')}
      </div>
    </div>
  );
}

export type TestState = 'idle' | 'testing' | 'ok' | 'fail';

/**
 * Test button with an inline result. `onTest` resolves with an optional
 * success detail or throws; the error message becomes the failure text.
 */
export function TestButton({
  label = 'Test connection',
  onTest,
  okText = 'Connected',
  disabled,
  onState,
}: {
  label?: string;
  onTest: () => Promise<string | void>;
  okText?: string;
  disabled?: boolean;
  onState?: (s: TestState, detail?: string) => void;
}): React.JSX.Element {
  const [s, setS] = useState<TestState>('idle');
  const [msg, setMsg] = useState<string>('');
  async function run(): Promise<void> {
    setS('testing');
    onState?.('testing');
    try {
      const detail = await onTest();
      const text = detail || okText;
      setMsg(text);
      setS('ok');
      onState?.('ok', text);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Test failed';
      setMsg(text);
      setS('fail');
      onState?.('fail', text);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 rounded-lg px-3.5 text-[13px]"
        disabled={disabled || s === 'testing'}
        onClick={() => void run()}
      >
        {s === 'testing' ? <Loader2 className="animate-spin" aria-hidden /> : <Zap aria-hidden />}
        {s === 'testing' ? 'Testing...' : label}
      </Button>
      {s === 'ok' && (
        <span className="inline-flex items-center gap-1.5 text-[13px] text-ok" role="status">
          <CircleCheck className="size-4" aria-hidden /> {msg}
        </span>
      )}
      {s === 'fail' && (
        <span
          className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-err"
          role="status"
        >
          <XCircle className="size-4 shrink-0" aria-hidden />{' '}
          <span className="truncate" title={msg}>
            {msg}
          </span>
        </span>
      )}
    </div>
  );
}

/** Token / tag input: Enter or comma adds, Backspace on empty removes the last. */
export function Chips({
  values,
  onChange,
  placeholder,
  mono,
  label,
  id,
}: {
  values: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  mono?: boolean;
  label?: string;
  id?: string;
}): React.JSX.Element {
  const [d, setD] = useState('');
  const add = (): void => {
    const t = d.trim().replace(/,$/, '').trim();
    if (t && !values.includes(t)) onChange([...values, t]);
    setD('');
  };
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-sunken p-1.5 focus-within:border-primary">
      {values.map((v) => (
        <span
          key={v}
          className={cn(
            'inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card pl-2 pr-1 text-[12.5px] text-foreground',
            mono && 'font-mono',
          )}
        >
          {v}
          <button
            type="button"
            aria-label={`Remove ${v}`}
            onClick={() => onChange(values.filter((x) => x !== v))}
            className="grid size-5 place-items-center rounded text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" aria-hidden />
          </button>
        </span>
      ))}
      <input
        id={id}
        aria-label={label}
        value={d}
        onChange={(e) => setD(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          }
          if (e.key === 'Backspace' && !d && values.length) onChange(values.slice(0, -1));
        }}
        onBlur={add}
        placeholder={values.length ? '' : placeholder}
        className="h-7 min-w-[140px] flex-1 bg-transparent px-1.5 text-[13.5px] outline-none placeholder:text-muted-foreground/60"
      />
    </div>
  );
}

export type PillTone = 'ok' | 'warn' | 'err' | 'muted' | 'primary';

const PILL_TONE: Record<PillTone, string> = {
  ok: 'bg-ok text-background',
  warn: 'bg-warn text-warn-foreground',
  err: 'bg-err text-background',
  primary: 'bg-primary text-primary-foreground',
  muted: 'bg-elevated-2 text-foreground',
};

/** Small status pill. Solid backgrounds only. */
export function StatusPill({
  tone,
  children,
  icon: Icon,
}: {
  tone: PillTone;
  children: ReactNode;
  icon?: LucideIcon;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[11px] font-semibold leading-none',
        PILL_TONE[tone],
      )}
    >
      {Icon && <Icon className="size-3" strokeWidth={2.5} aria-hidden />}
      {children}
    </span>
  );
}

/** Read-only value with a copy button. */
export function CopyField({
  value,
  onCopy,
  label = 'Copy',
}: {
  value: string;
  onCopy?: () => void;
  label?: string;
}): React.JSX.Element {
  return (
    <div className="flex h-10 items-center gap-2 rounded-lg border border-border bg-sunken pl-3 pr-1">
      <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).catch(() => undefined);
          onCopy?.();
        }}
        aria-label={label}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
      >
        <Copy className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/**
 * Sticky unsaved-changes bar. Renders only while `dirty`; also guards
 * navigation away from unsaved edits.
 */
export function SaveBar({
  dirty,
  onDiscard,
  onSave,
  saving,
  error,
  saveLabel = 'Save changes',
}: {
  dirty: boolean;
  onDiscard: () => void;
  onSave: () => void;
  saving?: boolean;
  /** A validation problem: shown in place of the message; disables Save. */
  error?: string | null;
  saveLabel?: string;
}): React.JSX.Element | null {
  useUnsavedChanges(dirty);
  if (!dirty) return null;
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-popover p-3 pl-5 shadow-2xl"
    >
      <span className={cn('size-2 rounded-full', error ? 'bg-err' : 'bg-warn')} aria-hidden />
      <span className="min-w-0 flex-1 text-[14px] text-foreground">
        {error ?? 'You have unsaved changes'}
      </span>
      <Button type="button" variant="ghost" disabled={saving} onClick={onDiscard}>
        Discard
      </Button>
      <Button
        type="button"
        disabled={saving || !!error}
        onClick={onSave}
        className="rounded-lg px-4 font-semibold"
      >
        {saving && <Loader2 className="animate-spin" aria-hidden />}
        {saving ? 'Saving...' : saveLabel}
      </Button>
    </div>
  );
}

/**
 * Wraps a settings page's controls for viewers who may read but not change
 * them (the server keeps the writes admin-only). When `readOnly`, a note says
 * why and a disabled fieldset turns every native control inside it off, so a
 * draft can never go dirty and no save is ever attempted.
 */
export function MemberReadOnly({
  readOnly,
  children,
}: {
  readOnly: boolean;
  children: ReactNode;
}): React.JSX.Element {
  if (!readOnly) return <>{children}</>;
  return (
    <div className="flex flex-col gap-5">
      <p
        role="note"
        className="flex items-center gap-2 rounded-xl border border-border bg-elevated px-4 py-3 text-[13.5px] text-muted-foreground"
      >
        <Lock className="size-4 shrink-0" aria-hidden />
        Only admins can change this.
      </p>
      <fieldset disabled aria-label="Read-only settings" className="m-0 min-w-0 border-0 p-0">
        {children}
      </fieldset>
    </div>
  );
}

/**
 * Draft state for a settings form: the editable value, whether it differs from
 * the saved base, and helpers to discard (`reset`) or accept (`commit`) it.
 */
export function useDraft<T>(initial: T): {
  v: T;
  set: (next: T | ((prev: T) => T)) => void;
  patch: (p: Partial<T>) => void;
  dirty: boolean;
  reset: () => void;
  commit: (next?: T) => void;
  base: T;
} {
  const [base, setBase] = useState(initial);
  const [v, setV] = useState(initial);
  const dirty = JSON.stringify(v) !== JSON.stringify(base);
  return {
    v,
    set: setV,
    patch: (p) => setV((prev) => ({ ...prev, ...p })),
    dirty,
    reset: () => setV(base),
    commit: (next) => {
      const n = next ?? v;
      setBase(n);
      setV(n);
    },
    base,
  };
}

export type ConnState = 'ok' | 'err' | 'off' | 'checking';

const CONN_WORD: Record<ConnState, string> = {
  ok: 'Connected',
  err: 'Unreachable',
  off: 'Off',
  checking: 'Checking',
};

/** Connection status used on every integration card: coloured dot, word, detail. */
export function Conn({
  state,
  detail,
  word,
}: {
  state: ConnState;
  detail?: string | null;
  /** Override the word (e.g. "Not tested"); the dot keeps the state's colour. */
  word?: string;
}): React.JSX.Element {
  const dot =
    state === 'ok'
      ? 'bg-ok'
      : state === 'err'
        ? 'bg-err'
        : state === 'checking'
          ? 'bg-warn'
          : 'bg-muted-foreground';
  return (
    <span
      className="inline-flex min-w-0 items-center gap-2 whitespace-nowrap text-[13px]"
      role="status"
      data-state={state}
    >
      <span className="relative flex size-2.5 shrink-0">
        {state === 'ok' && (
          <span
            className={cn(
              'absolute inline-flex size-full animate-ping rounded-full opacity-40',
              dot,
            )}
          />
        )}
        <span className={cn('relative inline-flex size-2.5 rounded-full', dot)} />
      </span>
      <span
        className={cn('font-medium', state === 'off' ? 'text-muted-foreground' : 'text-foreground')}
      >
        {word ?? CONN_WORD[state]}
      </span>
      {detail && (
        <span className="hidden truncate font-mono text-[12px] text-muted-foreground sm:inline">
          · {detail}
        </span>
      )}
    </span>
  );
}

/**
 * Connection state for an integration card. `off` while not configured.
 * With `check` and `auto`, a check runs on mount (Checking, then Connected or
 * Unreachable with the detail); a TestButton wired through `onState` updates
 * the same state. Without a check result yet the state is `untested`
 * (rendered as Off-coloured "Not checked"), never a guessed "Connected".
 */
export function useConnCheck(
  configured: boolean,
  check?: () => Promise<string | void>,
  opts: { auto?: boolean } = {},
): {
  state: ConnState;
  word?: string;
  detail: string | null;
  onState: (s: TestState, detail?: string) => void;
  recheck: () => void;
} {
  const [t, setT] = useState<{ state: ConnState; detail: string | null } | null>(null);
  const checkRef = useRef(check);
  checkRef.current = check;
  const onState = (s: TestState, detail?: string): void => {
    if (s === 'idle') return setT(null);
    setT({
      state: s === 'testing' ? 'checking' : s === 'ok' ? 'ok' : 'err',
      detail: s === 'testing' ? null : (detail ?? null),
    });
  };
  const recheck = (): void => {
    const fn = checkRef.current;
    if (!fn) return;
    onState('testing');
    fn().then(
      (d) => onState('ok', d || undefined),
      (e: unknown) => onState('fail', e instanceof Error ? e.message : 'Unreachable'),
    );
  };
  const auto = opts.auto ?? true;
  useEffect(() => {
    if (configured && auto && checkRef.current) recheck();
    // Re-check only when the configured state flips.
  }, [configured, auto]);
  if (!configured) return { state: 'off', detail: null, onState, recheck };
  if (t) return { ...t, onState, recheck };
  return { state: 'off', word: 'Not checked', detail: null, onState, recheck };
}
