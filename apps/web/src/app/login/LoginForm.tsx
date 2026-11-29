'use client';

import { useState } from 'react';
import { ArrowLeft, Fingerprint, Loader2 } from 'lucide-react';
import { Logo } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  AuthAlert,
  AuthField,
  PasswordInput,
  PasswordStrength,
  authInputCls,
  authInvalidCls,
} from '@/components/auth/AuthFields';
import { cn } from '@/lib/utils';
import { hardNavigate } from '@/lib/hard-navigate';

export type LoginOidc = { enabled: boolean; buttonLabel: string; localDisabled: boolean };

type Screen = 'signin' | 'totp' | 'newpw' | 'done';

type LoginUser = { mustChangePassword?: boolean };

/** Server format for a recovery code (api/auth/login/totp). */
const RECOVERY_CODE_PATTERN = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

/** Uppercase, drop anything but letters and digits, and re-insert the dashes:
 *  "abcd efgh jkmn" and "abcdefghjkmn" both become "ABCD-EFGH-JKMN". */
function formatRecoveryCode(raw: string): string {
  const chars = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  return chars.match(/.{1,4}/g)?.join('-') ?? '';
}
type LoginResponse = {
  user?: LoginUser;
  redirect_to?: string;
  requiresTotp?: boolean;
  challengeToken?: string;
};

const WRONG_CREDENTIALS = 'Wrong email or password.';

async function readMessage(r: Response, fallback: string): Promise<string> {
  const body = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
  return body.message ?? body.error ?? fallback;
}

export function LoginForm({
  next,
  returnTo,
  oidc,
}: {
  /** Already passed through safeNext. */
  next: string;
  /** Mobile in-app browser sign-in: a `bookkeeprr://` deep link (validated by the server). */
  returnTo: string | null;
  oidc: LoginOidc;
}): React.JSX.Element {
  const embedded = returnTo !== null;
  const ssoOnly = oidc.enabled && oidc.localDisabled;

  const [screen, setScreen] = useState<Screen>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [credError, setCredError] = useState(false);
  const [pending, setPending] = useState(false);

  // Two-factor
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);

  // Choose your password
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');

  // The app holds its own token in the embedded flow, so the browser cookie
  // only has to outlive the hand-off: always remember there.
  const remember = embedded ? true : keep;
  const returnToField = returnTo !== null ? { return_to: returnTo } : {};

  function finish(redirectTo: string | undefined): void {
    setScreen('done');
    hardNavigate(redirectTo ?? next);
  }

  function afterSignedIn(body: LoginResponse): void {
    if (body.user?.mustChangePassword === true) {
      setScreen('newpw');
      return;
    }
    finish(body.redirect_to);
  }

  function backToSignIn(): void {
    setScreen('signin');
    setChallenge(null);
    setCode('');
    setUseRecovery(false);
    setPassword('');
    setError(null);
    setCredError(false);
  }

  async function onSignIn(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setCredError(false);
    setPending(true);
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
          remember,
          ...returnToField,
        }),
      });
      if (!r.ok) {
        const msg = await readMessage(r, 'Sign-in failed.');
        if (r.status === 401 && msg === 'Invalid username or password') {
          setError(WRONG_CREDENTIALS);
          setCredError(true);
        } else {
          setError(msg);
        }
        return;
      }
      const body = (await r.json()) as LoginResponse;
      if (body.requiresTotp === true && body.challengeToken) {
        setChallenge(body.challengeToken);
        setCode('');
        setScreen('totp');
        return;
      }
      afterSignedIn(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  async function onVerify(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (challenge === null) return;
    setError(null);
    setPending(true);
    try {
      const r = await fetch('/api/auth/login/totp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          challengeToken: challenge,
          code: code.trim(),
          remember,
          ...returnToField,
        }),
      });
      if (!r.ok) {
        const msg = await readMessage(r, 'Verification failed.');
        if (r.status === 401 && /sign in again/i.test(msg)) {
          // The challenge is dead (too many wrong codes, or it expired): the
          // code box can never work again, so go back to the password step.
          const why = /too many/i.test(msg)
            ? 'Too many wrong codes.'
            : 'The two-factor check timed out.';
          backToSignIn();
          setError(`${why} Enter your password again to get a new code.`);
          return;
        }
        if (r.status === 401 && useRecovery && msg.startsWith('Invalid')) {
          // The server answers "Invalid code" for anything that is not a
          // well-formed recovery code, so never show the 30-second hint here.
          setError("That recovery code didn't work. Each one can only be used once.");
        } else if (r.status === 401 && msg.startsWith('Invalid code')) {
          setError("That code didn't match. Codes change every 30 seconds.");
        } else if (r.status === 401 && msg.startsWith('Invalid recovery code')) {
          setError("That recovery code didn't work. Each one can only be used once.");
        } else {
          setError(msg);
        }
        return;
      }
      afterSignedIn((await r.json()) as LoginResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  async function onChoosePassword(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const r = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ newPassword: newPw, remember, ...returnToField }),
      });
      if (!r.ok) {
        setError(await readMessage(r, 'Could not save the password.'));
        return;
      }
      const body = (await r.json()) as { redirect_to?: string };
      finish(body.redirect_to);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  const oidcParams: string[] = [];
  if (next !== '/') oidcParams.push(`next=${encodeURIComponent(next)}`);
  if (returnTo !== null) oidcParams.push(`return_to=${encodeURIComponent(returnTo)}`);
  if (!remember) oidcParams.push('remember=0');
  const oidcAction =
    oidcParams.length === 0
      ? '/api/auth/oidc/start'
      : `/api/auth/oidc/start?${oidcParams.join('&')}`;

  let body: React.ReactNode;
  if (screen === 'done') {
    body = (
      <div className="flex flex-col items-center py-10 text-center" role="status">
        <Loader2 className="size-7 animate-spin text-primary" aria-hidden />
        <div className="mt-4 font-display text-xl font-semibold">Signing you in</div>
        <div className="mt-1 text-[14px] text-muted-foreground">
          {embedded ? 'Returning to the app...' : 'Opening your library...'}
        </div>
        <button
          type="button"
          onClick={backToSignIn}
          className="mt-6 text-[13px] text-muted-foreground hover:text-foreground"
        >
          Back to sign in
        </button>
      </div>
    );
  } else if (screen === 'totp') {
    const ready = useRecovery ? RECOVERY_CODE_PATTERN.test(code) : code.length === 6;
    body = (
      <form onSubmit={(e) => void onVerify(e)} className="flex flex-col gap-5">
        <div>
          <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em]">
            Two-factor check
          </h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">
            {useRecovery
              ? 'Enter one of the recovery codes you saved when you set up two-factor.'
              : 'Enter the 6-digit code from your authenticator app.'}
          </p>
        </div>
        {error !== null && <AuthAlert>{error}</AuthAlert>}
        <AuthField
          label={useRecovery ? 'Recovery code' : 'Authentication code'}
          htmlFor="totp-code"
        >
          <input
            id="totp-code"
            key={useRecovery ? 'recovery' : 'totp'}
            autoFocus
            value={code}
            onChange={(e) =>
              setCode(
                useRecovery
                  ? formatRecoveryCode(e.target.value)
                  : e.target.value.replace(/\D/g, '').slice(0, 6),
              )
            }
            inputMode={useRecovery ? 'text' : 'numeric'}
            autoComplete={useRecovery ? 'off' : 'one-time-code'}
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={useRecovery ? 'XXXX-XXXX-XXXX' : '000000'}
            className={cn(
              authInputCls,
              'h-12 text-center font-mono text-[22px] tracking-[0.3em] placeholder:tracking-[0.3em]',
              useRecovery && 'text-[18px] tracking-[0.12em] placeholder:tracking-[0.12em]',
            )}
          />
        </AuthField>
        <Button
          type="submit"
          size="lg"
          loading={pending}
          disabled={!ready}
          className="w-full rounded-xl text-[15px] font-semibold"
        >
          Verify
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <button
            type="button"
            onClick={() => {
              setUseRecovery((v) => !v);
              setCode('');
              setError(null);
            }}
            className="font-medium text-primary hover:underline"
          >
            {useRecovery ? 'Use authenticator code' : 'Use a recovery code'}
          </button>
          <button
            type="button"
            onClick={backToSignIn}
            className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden /> Different account
          </button>
        </div>
      </form>
    );
  } else if (screen === 'newpw') {
    const mismatch = newPw2.length > 0 && newPw2 !== newPw;
    body = (
      <form onSubmit={(e) => void onChoosePassword(e)} className="flex flex-col gap-5">
        <div>
          <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em]">
            Choose your password
          </h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">
            An admin gave you a temporary password. Pick one only you know before continuing.
          </p>
        </div>
        {error !== null && <AuthAlert>{error}</AuthAlert>}
        <AuthField label="New password" htmlFor="new-password">
          <PasswordInput
            id="new-password"
            value={newPw}
            onChange={setNewPw}
            autoFocus
            autoComplete="new-password"
          />
          <PasswordStrength password={newPw} />
        </AuthField>
        <AuthField
          label="Confirm new password"
          htmlFor="confirm-password"
          error={mismatch ? "Doesn't match." : null}
        >
          <PasswordInput
            id="confirm-password"
            value={newPw2}
            onChange={setNewPw2}
            invalid={mismatch}
            autoComplete="new-password"
          />
        </AuthField>
        <Button
          type="submit"
          size="lg"
          loading={pending}
          disabled={newPw.length < 8 || newPw !== newPw2}
          className="w-full rounded-xl text-[15px] font-semibold"
        >
          Save and continue
        </Button>
      </form>
    );
  } else {
    body = (
      <div className="flex flex-col gap-5">
        <div>
          <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-0.02em]">
            Welcome back
          </h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            Sign in to pick up where you left off.
          </p>
        </div>
        {error !== null && <AuthAlert>{error}</AuthAlert>}
        {!ssoOnly && (
          <form onSubmit={(e) => void onSignIn(e)} className="flex flex-col gap-5">
            <AuthField label="Email" htmlFor="username">
              <input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                aria-invalid={credError || undefined}
                className={cn(authInputCls, credError && authInvalidCls)}
              />
            </AuthField>
            <AuthField label="Password" htmlFor="password">
              <PasswordInput
                id="password"
                value={password}
                onChange={setPassword}
                invalid={credError}
              />
            </AuthField>
            {!embedded && (
              <div className="flex items-center justify-between gap-3 text-[14px]">
                <label htmlFor="keep-signed-in" className="cursor-pointer">
                  Keep me signed in
                  <span className="block text-[12px] text-muted-foreground">
                    For 30 days on this browser
                  </span>
                </label>
                <Switch id="keep-signed-in" checked={keep} onCheckedChange={setKeep} />
              </div>
            )}
            <Button
              type="submit"
              size="lg"
              loading={pending}
              disabled={username.trim().length === 0 || password.length === 0}
              className="w-full rounded-xl text-[15px] font-semibold"
            >
              Sign in
            </Button>
          </form>
        )}
        {oidc.enabled && (
          <>
            {!ssoOnly && (
              <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> or{' '}
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            <form action={oidcAction} method="POST">
              <Button
                type="submit"
                size="lg"
                variant={ssoOnly ? 'default' : 'outline'}
                className={cn(
                  'w-full rounded-xl text-[15px] font-semibold',
                  !ssoOnly &&
                    'border-border bg-[var(--color-elevated)] hover:bg-[var(--color-hover)]',
                )}
              >
                <Fingerprint aria-hidden /> {oidc.buttonLabel || 'Sign in with SSO'}
              </Button>
            </form>
            {ssoOnly && (
              <p className="text-center text-[12.5px] text-muted-foreground">
                Email and password sign-in is turned off on this server.
              </p>
            )}
          </>
        )}
        <div className="border-t border-border pt-4 text-[13px] text-muted-foreground">
          New here or forgot your password? Ask the person who runs this server.
        </div>
      </div>
    );
  }

  return (
    <div className="login-card">
      <div className="mb-8">
        <Logo size={30} />
      </div>
      {body}
    </div>
  );
}
