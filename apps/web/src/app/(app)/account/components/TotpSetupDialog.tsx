'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Check, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-fetch';

type SetupData = {
  secret: string;
  otpauthUri: string;
  qrCodeDataUrl: string;
  recoveryCodes: string[];
};

type Props = {
  /**
   * Called once the dialog closes, however it was closed (Cancel, Done,
   * Escape, backdrop, close button). The parent should re-read the account
   * so the page shows the server's two-factor state.
   */
  onClose: () => void;
  /** Two-factor is now on server side (verified here, or already on). */
  onEnabled: () => void;
};

const SETUP_FAILED = 'Could not initialize 2FA setup. Please try again.';

export function TotpSetupDialog({ onClose, onEnabled }: Props): React.JSX.Element {
  const [step, setStep] = useState<'loading' | 'scan' | 'verify' | 'codes'>('loading');
  const [setupData, setSetupData] = useState<SetupData | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const [password, setPassword] = useState('');

  // Set once the server has turned two-factor on, so closing the dialog by
  // any route reports it (the page must not keep showing "Off").
  const enabledRef = useRef(false);

  // Load setup data on mount.
  useEffect(() => {
    let ignore = false;
    apiFetch('/api/auth/me/totp/setup', { method: 'POST' })
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as
          (Partial<SetupData> & { message?: string }) | null;
        if (!r.ok) throw new Error(body?.message ?? SETUP_FAILED);
        if (
          body === null ||
          typeof body.secret !== 'string' ||
          typeof body.qrCodeDataUrl !== 'string' ||
          !Array.isArray(body.recoveryCodes)
        ) {
          throw new Error(SETUP_FAILED);
        }
        return body as SetupData;
      })
      .then((data) => {
        if (ignore) return;
        setSetupData(data);
        setStep('scan');
      })
      .catch((e: unknown) => {
        if (ignore) return;
        setError(e instanceof Error && e.message ? e.message : SETUP_FAILED);
      });
    return () => {
      ignore = true;
    };
  }, []);

  function markEnabled(): void {
    if (enabledRef.current) return;
    enabledRef.current = true;
    onEnabled();
  }

  function close(): void {
    if (pending) return;
    onClose();
  }

  function copyToClipboard(text: string, which: 'secret' | 'codes'): void {
    void navigator.clipboard.writeText(text).then(() => {
      if (which === 'secret') {
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedCodes(true);
        setTimeout(() => setCopiedCodes(false), 2000);
      }
    });
  }

  async function handleVerify(): Promise<void> {
    if (!setupData) return;
    if (password === '') {
      setError('Enter your current password.');
      return;
    }
    if (code.length !== 6 || !/^\d{6}$/.test(code)) {
      setError('Please enter a 6-digit code.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const r = await apiFetch('/api/auth/me/totp/enable', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          secret: setupData.secret,
          code,
          recoveryCodes: setupData.recoveryCodes,
          currentPassword: password,
        }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        if (r.status === 409) {
          // Already on (enabled elsewhere meanwhile): refresh the account view.
          markEnabled();
        }
        if (r.status === 403 || r.status === 429) setPassword('');
        setError(body.message ?? 'Verification failed. Please try again.');
        return;
      }
      setPassword('');
      markEnabled();
      setStep('codes');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setPending(false);
    }
  }

  // While a request runs, and on the recovery-codes step until the user has
  // ticked "I've saved my recovery codes" (the codes are shown only once),
  // nothing but the explicit buttons may close the dialog: Escape, the
  // backdrop and the corner X are all off.
  const guarded = pending || (step === 'codes' && !confirmed);

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent
        className="flex max-h-[88vh] max-w-md flex-col gap-0 overflow-hidden rounded-xl border-border bg-card p-0"
        onEscapeKeyDown={(e) => {
          if (guarded) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (guarded) e.preventDefault();
        }}
        showCloseButton={!guarded}
      >
        {/* Header */}
        <div className="border-b border-border p-5 pr-12">
          <DialogTitle className="font-display text-base font-semibold text-foreground">
            Set up two-factor authentication
          </DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1.5 flex gap-2 text-xs text-muted-foreground">
              {(['scan', 'verify', 'codes'] as const).map((s, i) => (
                <span key={s} className="flex items-center gap-1">
                  {i > 0 && <span aria-hidden>→</span>}
                  <span className={step === s ? 'font-medium text-primary' : ''}>
                    {s === 'scan' ? 'Scan QR' : s === 'verify' ? 'Verify code' : 'Save codes'}
                  </span>
                </span>
              ))}
            </div>
          </DialogDescription>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5">
          {step === 'loading' &&
            (error ? (
              <p className="text-xs text-[var(--color-err)]">{error}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Preparing your authenticator setup…</p>
            ))}

          {step === 'scan' && setupData && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Open your authenticator app (e.g. Google Authenticator, Authy, 1Password) and scan
                the QR code below.
              </p>
              <div className="flex justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={setupData.qrCodeDataUrl}
                  alt="Authenticator QR code"
                  className="h-44 w-44 rounded-md"
                />
              </div>
              <div>
                <p className="mb-1.5 text-xs text-muted-foreground">Or enter manually:</p>
                <div className="flex items-center gap-2 rounded-md border border-border bg-[var(--color-sunken)] p-2.5">
                  <code className="flex-1 break-all font-mono text-xs text-foreground">
                    {setupData.secret}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy secret"
                    onClick={() => copyToClipboard(setupData.secret, 'secret')}
                    className="shrink-0 rounded p-1.5 hover:bg-muted"
                  >
                    {copiedSecret ? (
                      <Check className="h-3.5 w-3.5 text-primary" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                  </button>
                </div>
              </div>
              {error && <p className="text-xs text-[var(--color-err)]">{error}</p>}
            </div>
          )}

          {step === 'verify' && setupData && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Enter your current password and the 6-digit code from your authenticator app to
                confirm the setup.
              </p>
              <Field label="Current password" htmlFor="totp-current-password" required>
                <Input
                  id="totp-current-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  autoFocus
                />
              </Field>
              <Field label="Verification code" htmlFor="totp-code" required>
                <Input
                  id="totp-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleVerify();
                  }}
                />
              </Field>
              {error && <p className="text-xs text-[var(--color-err)]">{error}</p>}
            </div>
          )}

          {step === 'codes' && setupData && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-md border border-border bg-[var(--color-elevated)] p-3 text-sm text-foreground">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[var(--color-warn)] text-[var(--color-warn-foreground)]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                </span>
                <p>
                  Save these recovery codes somewhere safe. If you lose access to your authenticator
                  app, these are the only way to sign in.
                </p>
              </div>
              <div className="rounded-md border border-border bg-[var(--color-sunken)] p-3">
                <div className="grid grid-cols-2 gap-1.5">
                  {setupData.recoveryCodes.map((c) => (
                    <code key={c} className="font-mono text-xs text-foreground">
                      {c}
                    </code>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyToClipboard(setupData.recoveryCodes.join('\n'), 'codes')}
                  className="flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {copiedCodes ? (
                    <Check className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedCodes ? 'Copied!' : 'Copy all codes'}
                </button>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                I&apos;ve saved my recovery codes in a safe place
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
          {step !== 'codes' && (
            <Button variant="outline" onClick={close} disabled={pending}>
              Cancel
            </Button>
          )}

          {step === 'scan' && <Button onClick={() => setStep('verify')}>Continue</Button>}

          {step === 'verify' && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setStep('scan');
                  setCode('');
                  setPassword('');
                  setError(null);
                }}
                disabled={pending}
              >
                Back
              </Button>
              <Button onClick={() => void handleVerify()} loading={pending}>
                Verify
              </Button>
            </>
          )}

          {step === 'codes' && (
            <Button onClick={close} disabled={!confirmed}>
              Done, 2FA is on
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
