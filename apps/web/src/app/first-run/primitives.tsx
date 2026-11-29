'use client';

import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { AuthField, authInputCls, authInvalidCls } from '@/components/auth/AuthFields';
import { cn } from '@/lib/utils';

/** Form building blocks for the first-run wizard, on the shared auth-card look. */

type FieldProps = {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string | null;
  right?: React.ReactNode;
  children: React.ReactNode;
};

export function Field({ right, ...props }: FieldProps): React.JSX.Element {
  if (right === undefined) return <AuthField {...props} />;
  return (
    <div className="relative">
      <div className="absolute right-0 top-0">{right}</div>
      <AuthField {...props} />
    </div>
  );
}

type ObInputProps = {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  mono?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  disabled?: boolean;
};

export function ObInput({
  id,
  value,
  onChange,
  type = 'text',
  placeholder,
  mono,
  autoFocus,
  invalid,
  inputMode,
  autoComplete,
  onKeyDown,
  onBlur,
  disabled,
}: ObInputProps): React.JSX.Element {
  return (
    <input
      id={id}
      className={cn(
        authInputCls,
        'h-10',
        mono && 'font-mono text-[13.5px]',
        invalid && authInvalidCls,
      )}
      value={value}
      type={type}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      inputMode={inputMode}
      spellCheck={false}
      autoComplete={autoComplete ?? 'off'}
      autoCapitalize="none"
      aria-invalid={invalid || undefined}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

type ObBtnProps = {
  children: React.ReactNode;
  variant?: 'primary' | 'outline' | 'ghost';
  onClick?: () => void;
  disabled?: boolean;
  full?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit';
};

export function ObBtn({
  children,
  variant = 'primary',
  onClick,
  disabled,
  full,
  loading,
  type = 'button',
}: ObBtnProps): React.JSX.Element {
  return (
    <Button
      type={type}
      variant={variant === 'primary' ? 'default' : variant}
      onClick={onClick}
      disabled={disabled}
      loading={loading}
      className={cn(
        'rounded-lg',
        variant === 'outline' &&
          'border-border bg-[var(--color-elevated)] hover:bg-[var(--color-hover)]',
        full && 'w-full',
      )}
    >
      {children}
    </Button>
  );
}

export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}): React.JSX.Element {
  return <Switch checked={on} onCheckedChange={onChange} aria-label={label} />;
}

/** Solid status pill (never translucent). */
export function StatusPill({
  tone,
  children,
}: {
  tone: 'ok' | 'err';
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 font-mono text-[11px] font-semibold',
        // The ok green is light: white on it is low contrast, so it takes the
        // constant dark --color-status-foreground ink (it never flips by mode).
        tone === 'ok'
          ? 'bg-[var(--color-ok)] text-[var(--color-status-foreground)]'
          : 'bg-[var(--color-err)] text-white',
      )}
    >
      {tone === 'ok' && <Check className="size-3" strokeWidth={3} aria-hidden />}
      {children}
    </span>
  );
}

/** Inline result line under a Test / Save button. */
export function StatusLine({
  tone,
  children,
}: {
  tone: 'ok' | 'err' | 'muted';
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex items-start gap-1.5 text-[13px]',
        tone === 'ok' && 'text-[var(--color-ok)]',
        tone === 'err' && 'text-[var(--color-err)]',
        tone === 'muted' && 'text-muted-foreground',
      )}
    >
      {children}
    </div>
  );
}

export function StepEyebrow({ n }: { n: number }): React.JSX.Element {
  return (
    <div className="font-mono text-[12px] uppercase tracking-[0.14em] text-primary">
      Step {n} of 5
    </div>
  );
}

export function StepTitle({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <h1 className="mt-2 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] md:text-[30px]">
      {children}
    </h1>
  );
}

export function StepLede({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="mt-2 text-[15px] text-muted-foreground">{children}</p>;
}
