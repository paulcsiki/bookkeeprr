'use client';

import { useState } from 'react';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { analyzePw } from '@/app/first-run/pw-score';

/**
 * Shared building blocks for the sign-in card, the change-password card and
 * the first-run wizard: a 44px input look, a show/hide password input, a
 * strength meter and a solid error alert.
 */

export const authInputCls =
  'flex h-11 w-full min-w-0 rounded-lg border border-input bg-[var(--color-sunken)] px-3 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60';

export const authInvalidCls = 'border-[var(--color-err)] focus:border-[var(--color-err)]';

export function AuthField({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string | null;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="block min-w-0">
      <label htmlFor={htmlFor} className="text-[13.5px] font-medium text-foreground">
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="mt-1.5 text-[12.5px] text-[var(--color-err)]">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-[12.5px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function PasswordInput({
  id,
  value,
  onChange,
  invalid,
  autoFocus,
  autoComplete = 'current-password',
  placeholder,
  disabled,
  ariaLabel,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}): React.JSX.Element {
  const [show, setShow] = useState(false);
  return (
    <div
      className={cn(
        'flex h-11 items-center rounded-lg border border-input bg-[var(--color-sunken)] pl-3 pr-1 transition-colors focus-within:border-primary',
        invalid && authInvalidCls,
        disabled && 'opacity-60',
      )}
    >
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground"
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? 'Hide password' : 'Show password'}
        className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

const LEVEL_COLOR = ['', 'var(--color-err)', 'var(--color-warn)', 'var(--color-ok)'] as const;

/** Three-segment strength meter driven by `analyzePw` (pw-score.ts). */
export function PasswordStrength({ password }: { password: string }): React.JSX.Element | null {
  if (password.length === 0) return null;
  const pw = analyzePw(password);
  return (
    <div className="mt-2" data-testid="pw-strength" data-level={pw.level}>
      <div className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 flex-1 rounded-full bg-[var(--color-elevated-2)]"
            style={i < pw.level ? { background: LEVEL_COLOR[pw.level] } : undefined}
          />
        ))}
      </div>
      <div className="mt-1 text-[12px] text-muted-foreground">
        <span className="font-medium text-foreground">{pw.label}</span>
        {pw.strong ? null : <> - {pw.hint}</>}
      </div>
    </div>
  );
}

/** Solid error alert (`--color-err` fill). */
export function AuthAlert({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl bg-[var(--color-err)] p-3 text-[13.5px] font-medium text-white"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </div>
  );
}
