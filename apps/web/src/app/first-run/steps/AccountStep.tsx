'use client';

import { useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { AuthAlert, PasswordInput, PasswordStrength } from '@/components/auth/AuthFields';
import { Field, ObInput, StepEyebrow, StepLede, StepTitle } from '../primitives';
import { emailProblem, isValidEmail } from '@/lib/email';

export type AccountDraft = {
  email: string;
  password: string;
  confirm: string;
  /** BOOKKEEPRR_SETUP_TOKEN, asked for only when the server sets one. */
  setupToken?: string;
};

/** Why Continue is disabled on the account step, or null when it can go. */
export function accountBlockedReason(d: AccountDraft, setupTokenRequired = false): string | null {
  if (setupTokenRequired && (d.setupToken ?? '').trim().length === 0) {
    return 'Enter the setup token';
  }
  if (d.email.trim().length === 0) return 'Enter your email';
  if (!isValidEmail(d.email)) return emailProblem(d.email).replace(/\.$/, '');
  if (d.password.length < 8) return 'Use at least 8 characters for the password';
  if (d.password !== d.confirm) return 'The passwords need to match';
  return null;
}

type Props = {
  /** Set once an admin exists: the step is done and read-only. */
  created: { email: string | null } | null;
  draft: AccountDraft;
  onDraft: (d: AccountDraft) => void;
  error: string | null;
  onSubmit: () => void;
  /** The server sets BOOKKEEPRR_SETUP_TOKEN: ask for it. */
  setupTokenRequired?: boolean;
};

export function AccountStep({
  created,
  draft,
  onDraft,
  error,
  onSubmit,
  setupTokenRequired = false,
}: Props): React.JSX.Element {
  const [emailTouched, setEmailTouched] = useState(false);
  if (created !== null) {
    return (
      <div className="max-w-[560px]">
        <StepEyebrow n={2} />
        <StepTitle>Your admin account</StepTitle>
        <div className="mt-7 flex items-start gap-3 rounded-xl border border-border bg-[var(--color-elevated)] p-4">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-[var(--color-ok)]" aria-hidden />
          <div className="min-w-0">
            <div className="text-[14.5px] font-semibold">Admin account created</div>
            <div className="mt-0.5 text-[13.5px] text-muted-foreground">
              {created.email !== null ? (
                <>
                  Sign in with <span className="font-mono text-foreground">{created.email}</span>.
                  You can change the password later in Account.
                </>
              ) : (
                'This server already has an admin account. You can change it later in Account.'
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Judge the email once the field is left or the form submitted, not while typing.
  const emailBad = emailTouched && draft.email.trim().length > 0 && !isValidEmail(draft.email);
  const mismatch = draft.confirm.length > 0 && draft.confirm !== draft.password;
  return (
    <div className="max-w-[560px]">
      <StepEyebrow n={2} />
      <StepTitle>Create your admin account</StepTitle>
      <StepLede>
        This account runs the server: settings, users and downloads. Keep the password somewhere
        safe.
      </StepLede>
      <form
        className="mt-7 flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setEmailTouched(true);
          onSubmit();
        }}
      >
        {error !== null && <AuthAlert>{error}</AuthAlert>}
        {setupTokenRequired && (
          <Field
            label="Setup token"
            htmlFor="setup-token"
            hint="The BOOKKEEPRR_SETUP_TOKEN value set on the server. Only someone who has it can create the admin."
          >
            <ObInput
              id="setup-token"
              value={draft.setupToken ?? ''}
              onChange={(setupToken) => onDraft({ ...draft, setupToken })}
              autoComplete="off"
            />
          </Field>
        )}
        <Field
          label="Email"
          htmlFor="admin-email"
          error={emailBad ? emailProblem(draft.email) : null}
          hint="You sign in with this. It also shows your profile picture."
        >
          <ObInput
            id="admin-email"
            type="email"
            inputMode="email"
            value={draft.email}
            onChange={(email) => onDraft({ ...draft, email })}
            onBlur={() => setEmailTouched(true)}
            placeholder="you@example.com"
            autoComplete="username"
            invalid={emailBad}
            autoFocus
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Password" htmlFor="admin-password">
            <PasswordInput
              id="admin-password"
              value={draft.password}
              onChange={(password) => onDraft({ ...draft, password })}
              autoComplete="new-password"
            />
            <PasswordStrength password={draft.password} />
          </Field>
          <Field
            label="Confirm password"
            htmlFor="admin-confirm"
            error={mismatch ? "Doesn't match yet." : null}
          >
            <PasswordInput
              id="admin-confirm"
              value={draft.confirm}
              onChange={(confirm) => onDraft({ ...draft, confirm })}
              invalid={mismatch}
              autoComplete="new-password"
            />
          </Field>
        </div>
        {!setupTokenRequired && (
          <p className="text-[13px] text-muted-foreground">
            Reachable from the internet? Set{' '}
            <span className="font-mono">BOOKKEEPRR_SETUP_TOKEN</span> on the server so only you can
            finish setup.
          </p>
        )}
        {/* Enter in a field submits; the footer Continue does the same. */}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </div>
  );
}
