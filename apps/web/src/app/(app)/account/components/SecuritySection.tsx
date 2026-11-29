'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  Check,
  CircleCheck,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';
import { isLocalAccount, useAccountMe } from '../account-me';
import { Btn, Card, DangerButton, FieldError, Modal, PageHead, Pill, PwField, Row } from './ui';
import { TotpSetupDialog } from './TotpSetupDialog';

const MIN_PASSWORD = 8;

/** 0-4 rough strength score for the meter (the server enforces the real policy). */
export function passwordStrength(p: string): number {
  let s = 0;
  if (p.length >= MIN_PASSWORD) s++;
  if (p.length >= 12) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return s;
}

function strengthColor(score: number): string {
  if (score <= 1) return 'bg-[var(--color-err)]';
  if (score === 2) return 'bg-[var(--color-warn)]';
  return 'bg-[var(--color-ok)]';
}

/** Account > Sign-in & security: password and two-factor. */
export function SecuritySection(): React.JSX.Element {
  const { me } = useAccountMe();
  return (
    <>
      <PageHead title="Sign-in & security" desc="Your password and two-factor authentication." />
      <div className="flex flex-col gap-5">
        <PasswordCard />
        {isLocalAccount(me) ? (
          <TwoFactorCard />
        ) : (
          <Card
            title="Two-factor authentication"
            icon={ShieldCheck}
            desc="Your sign-in provider handles two-factor for this account."
          />
        )}
      </div>
    </>
  );
}

function PasswordCard(): React.JSX.Element {
  const { me } = useAccountMe();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isLocalAccount(me)) {
    return (
      <Card title="Password" icon={Lock}>
        <div className="flex items-center gap-3 px-5 py-5 text-[13.5px] text-muted-foreground">
          <Globe className="size-5 shrink-0" aria-hidden />
          {me.authSource === 'oidc'
            ? 'You sign in with single sign-on. Change your password with your sign-in provider.'
            : 'You sign in with reverse-proxy sign-in. Change your password with the sign-in service behind your proxy.'}
        </div>
      </Card>
    );
  }

  const score = passwordStrength(next);
  const mismatch = confirm.length > 0 && confirm !== next;
  const same = next.length > 0 && next === current;
  const ok = current.length > 0 && next.length >= MIN_PASSWORD && confirm === next && !same;

  async function submit(): Promise<void> {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      // No `remember`: the server keeps this session's "keep me signed in" choice.
      const r = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        if (body.message === 'Current password incorrect') setWrong(true);
        else setError(body.message ?? 'Could not change your password.');
        return;
      }
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success('Password changed', {
        description: "You're signed out on your other devices.",
      });
    } catch {
      setError('Could not change your password. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Password" icon={Lock} desc="Changing it signs you out on your other devices.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="divide-y divide-border"
      >
        <Row label="Current password" htmlFor="current-password">
          <PwField
            id="current-password"
            label="Current password"
            value={current}
            onChange={(v) => {
              setCurrent(v);
              setWrong(false);
            }}
            invalid={wrong}
            autoComplete="current-password"
          />
          {wrong && <FieldError>That&apos;s not your current password.</FieldError>}
        </Row>
        <Row label="New password" htmlFor="new-password" help="At least 8 characters.">
          <PwField
            id="new-password"
            label="New password"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
          />
          {next.length > 0 && (
            <div className="mt-2">
              <div className="flex gap-1" aria-hidden>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-1.5 flex-1 rounded-full',
                      i < score ? strengthColor(score) : 'bg-[var(--color-elevated-2)]',
                    )}
                  />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[12px] text-muted-foreground">
                <span data-testid="password-strength">
                  {next.length < MIN_PASSWORD
                    ? `${MIN_PASSWORD - next.length} more characters`
                    : score <= 1
                      ? 'Weak'
                      : score === 2
                        ? 'Okay'
                        : 'Strong'}
                </span>
                {same && (
                  <span className="text-[var(--color-err)]">Same as your current password</span>
                )}
              </div>
            </div>
          )}
        </Row>
        <Row label="Confirm new password" htmlFor="confirm-password">
          <PwField
            id="confirm-password"
            label="Confirm new password"
            value={confirm}
            onChange={setConfirm}
            invalid={mismatch}
            autoComplete="new-password"
          />
          {mismatch && <FieldError>Doesn&apos;t match.</FieldError>}
        </Row>
        <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-4">
          {error !== null && (
            <span className="mr-auto text-[12.5px] text-[var(--color-err)]">{error}</span>
          )}
          <button
            type="submit"
            disabled={!ok || busy}
            className="h-9 rounded-lg bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {busy ? 'Changing...' : 'Change password'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function TwoFactorCard(): React.JSX.Element {
  const { me, patchMe } = useAccountMe();
  const [setupOpen, setSetupOpen] = useState(false);
  const [dialog, setDialog] = useState<'disable' | 'regenerate' | null>(null);
  const on = me.totpEnabledAt !== null;

  // After the setup dialog closes (by any route), take the two-factor state
  // from the server so the card can never disagree with it.
  async function settleTwoFactor(): Promise<void> {
    try {
      const r = await apiFetch('/api/auth/me');
      if (!r.ok) return;
      const body = (await r.json().catch(() => null)) as {
        user?: { totpEnabledAt?: number | null } | null;
      } | null;
      const at = body?.user?.totpEnabledAt;
      if (at === null || typeof at === 'number') patchMe({ totpEnabledAt: at });
    } catch {
      // Offline: keep what the dialog reported.
    }
  }
  const since =
    me.totpEnabledAt !== null
      ? new Date(me.totpEnabledAt).toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : null;

  return (
    <>
      <Card
        title="Two-factor authentication"
        desc="A code from an authenticator app, asked for when you sign in on a new device."
        icon={ShieldCheck}
        right={
          on ? (
            <Pill tone="ok" icon={Check}>
              On
            </Pill>
          ) : (
            <Pill tone="warn">Off</Pill>
          )
        }
      >
        {on ? (
          <>
            <Row label="Authenticator app" help={since !== null ? `Turned on ${since}` : undefined}>
              <div className="flex md:justify-end">
                <Pill tone="ok" icon={CircleCheck}>
                  Active
                </Pill>
              </div>
            </Row>
            <Row
              label="Recovery codes"
              help="One-time codes for when you don't have your phone. Making new ones retires the old ones."
            >
              <div className="flex md:justify-end">
                <Btn icon={RefreshCw} onClick={() => setDialog('regenerate')}>
                  Make new codes
                </Btn>
              </div>
            </Row>
            <div className="flex justify-end px-5 py-4">
              <Btn variant="ghost" icon={ShieldOff} onClick={() => setDialog('disable')}>
                Turn off two-factor
              </Btn>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-4 px-5 py-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--color-warn)] text-[var(--color-warn-foreground)]">
              <ShieldOff className="size-5" aria-hidden />
            </span>
            <p className="min-w-0 flex-1 text-[13.5px] text-muted-foreground">
              Anyone with your password can sign in. Two-factor takes about a minute to set up with
              any authenticator app.
            </p>
            <Btn variant="primary" icon={ShieldCheck} onClick={() => setSetupOpen(true)}>
              Set up
            </Btn>
          </div>
        )}
      </Card>

      {setupOpen && (
        <TotpSetupDialog
          onClose={() => {
            setSetupOpen(false);
            void settleTwoFactor();
          }}
          onEnabled={() => {
            patchMe({ totpEnabledAt: Date.now() });
            toast.success('Two-factor is on');
          }}
        />
      )}
      <PasswordConfirmDialog
        mode={dialog}
        onClose={() => setDialog(null)}
        onDisabled={() => {
          patchMe({ totpEnabledAt: null });
          toast.success('Two-factor is off');
        }}
      />
    </>
  );
}

/** Password-confirmed 2FA actions: turn off, or make new recovery codes. */
function PasswordConfirmDialog({
  mode,
  onClose,
  onDisabled,
}: {
  mode: 'disable' | 'regenerate' | null;
  onClose: () => void;
  onDisabled: () => void;
}): React.JSX.Element {
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);

  function close(): void {
    if (pending) return;
    setPassword('');
    setError(null);
    setCodes(null);
    onClose();
  }

  async function confirm(): Promise<void> {
    if (!password || pending || mode === null) return;
    setPending(true);
    setError(null);
    try {
      const r = await apiFetch(
        mode === 'disable' ? '/api/auth/me/totp' : '/api/auth/me/totp/recovery-codes/regenerate',
        {
          method: mode === 'disable' ? 'DELETE' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password }),
        },
      );
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? 'That did not work. Check your password and try again.');
        return;
      }
      setPassword('');
      if (mode === 'disable') {
        onDisabled();
        setPending(false);
        onClose();
        return;
      }
      const body = (await r.json().catch(() => null)) as { recoveryCodes?: unknown } | null;
      if (!Array.isArray(body?.recoveryCodes)) {
        setError('Something went wrong. Please try again.');
        return;
      }
      setCodes(body.recoveryCodes as string[]);
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setPending(false);
    }
  }

  const disable = mode === 'disable';
  return (
    <Modal
      open={mode !== null}
      onOpenChange={(o) => {
        if (!o) close();
      }}
      icon={disable ? ShieldOff : RefreshCw}
      tone={disable ? 'danger' : undefined}
      title={
        disable
          ? 'Turn off two-factor?'
          : codes !== null
            ? 'Your new recovery codes'
            : 'Make new recovery codes?'
      }
      sub={
        disable
          ? 'Anyone with your password could then sign in. Enter it to confirm.'
          : codes !== null
            ? 'Each gets you in once. Keep them somewhere safe, like your password manager. The old ones no longer work.'
            : 'Your current recovery codes stop working. Enter your password to confirm.'
      }
      width={460}
      footer={
        codes !== null ? (
          <Btn variant="primary" onClick={close}>
            Done
          </Btn>
        ) : (
          <>
            <Btn variant="ghost" onClick={close} disabled={pending}>
              Cancel
            </Btn>
            {disable ? (
              <DangerButton disabled={!password || pending} onClick={() => void confirm()}>
                {pending ? 'Turning off...' : 'Turn off two-factor'}
              </DangerButton>
            ) : (
              <Btn variant="primary" disabled={!password || pending} onClick={() => void confirm()}>
                {pending ? 'Making codes...' : 'Make new codes'}
              </Btn>
            )}
          </>
        )
      }
    >
      {codes !== null ? (
        <div>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-[var(--color-sunken)] p-4 font-mono text-[14px] text-foreground">
            {codes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <div className="mt-3">
            <Btn
              icon={Copy}
              onClick={() =>
                void navigator.clipboard
                  .writeText(codes.join('\n'))
                  .then(() => toast.success('Recovery codes copied'))
              }
            >
              Copy
            </Btn>
          </div>
        </div>
      ) : (
        <div>
          <label htmlFor="totp-confirm-password" className="block text-[13.5px] font-medium">
            Current password
          </label>
          <div className="mt-1.5">
            <PwField
              id="totp-confirm-password"
              label="Current password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                setError(null);
              }}
              invalid={error !== null}
              autoComplete="current-password"
              autoFocus
              onEnter={() => void confirm()}
            />
            {error !== null && <FieldError>{error}</FieldError>}
          </div>
        </div>
      )}
    </Modal>
  );
}
