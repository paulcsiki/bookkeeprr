'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Logo } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import { hardNavigate } from '@/lib/hard-navigate';
import {
  AuthAlert,
  AuthField,
  PasswordInput,
  PasswordStrength,
} from '@/components/auth/AuthFields';

export function ChangePasswordForm(): React.JSX.Element {
  const [forced, setForced] = useState<boolean | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void fetch('/api/auth/me')
      .then((r) => r.json())
      .then((body: { user: { mustChangePassword: boolean } | null }) =>
        setForced(body.user?.mustChangePassword ?? false),
      )
      .catch(() => setForced(false));
  }, []);

  async function onSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const body: Record<string, unknown> = { newPassword };
      if (forced === false) body.currentPassword = currentPassword;
      const r = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const rj = (await r.json().catch(() => ({}))) as { message?: string };
        setError(rj.message ?? 'Could not save the password.');
        return;
      }
      hardNavigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  const mismatch = confirm.length > 0 && confirm !== newPassword;
  const ready =
    newPassword.length >= 8 &&
    newPassword === confirm &&
    (forced === true || currentPassword.length > 0);

  return (
    <div className="login-card">
      <div className="mb-8">
        <Logo size={30} />
      </div>
      {forced === null ? (
        <div className="flex justify-center py-10" role="status" aria-label="Loading">
          <Loader2 className="size-6 animate-spin text-primary" aria-hidden />
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-5">
          <div>
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em]">
              {forced ? 'Choose your password' : 'Change your password'}
            </h1>
            <p className="mt-1.5 text-[14.5px] text-muted-foreground">
              {forced
                ? 'An admin gave you a temporary password. Pick one only you know before continuing.'
                : 'Saving a new password signs you out on your other devices.'}
            </p>
          </div>
          {error !== null && <AuthAlert>{error}</AuthAlert>}
          {!forced && (
            <AuthField label="Current password" htmlFor="current">
              <PasswordInput
                id="current"
                value={currentPassword}
                onChange={setCurrentPassword}
                autoFocus
              />
            </AuthField>
          )}
          <AuthField label="New password" htmlFor="new">
            <PasswordInput
              id="new"
              value={newPassword}
              onChange={setNewPassword}
              autoFocus={forced}
              autoComplete="new-password"
            />
            <PasswordStrength password={newPassword} />
          </AuthField>
          <AuthField
            label="Confirm new password"
            htmlFor="confirm"
            error={mismatch ? "Doesn't match." : null}
          >
            <PasswordInput
              id="confirm"
              value={confirm}
              onChange={setConfirm}
              invalid={mismatch}
              autoComplete="new-password"
            />
          </AuthField>
          <Button
            type="submit"
            size="lg"
            loading={pending}
            disabled={!ready}
            className="w-full rounded-xl text-[15px] font-semibold"
          >
            Save and continue
          </Button>
        </form>
      )}
    </div>
  );
}
