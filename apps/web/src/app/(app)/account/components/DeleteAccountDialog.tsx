'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { Btn, DangerButton, FieldError, Modal, PwField } from './ui';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Confirms account deletion with the current password (DELETE /api/auth/me). */
export function DeleteAccountDialog({ open, onOpenChange }: Props): React.JSX.Element {
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onConfirm(): Promise<void> {
    if (!password || pending) return;
    setPending(true);
    setError(null);
    try {
      const r = await apiFetch('/api/auth/me', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: password }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        setError(
          r.status === 403
            ? "That's not your current password."
            : (body.message ?? 'Could not delete your account.'),
        );
        return;
      }
      window.location.href = '/login';
    } catch {
      setError('Could not delete your account. Please try again.');
    } finally {
      setPending(false);
    }
  }

  function handleOpenChange(next: boolean): void {
    if (pending) return;
    setPassword('');
    setError(null);
    onOpenChange(next);
  }

  return (
    <Modal
      open={open}
      onOpenChange={handleOpenChange}
      icon={Trash2}
      tone="danger"
      title="Delete your account?"
      sub="This can't be undone. You're signed out on every device."
      width={460}
      footer={
        <>
          <Btn variant="ghost" onClick={() => handleOpenChange(false)} disabled={pending}>
            Cancel
          </Btn>
          <DangerButton disabled={!password || pending} onClick={() => void onConfirm()}>
            {pending ? 'Deleting...' : 'Delete account'}
          </DangerButton>
        </>
      }
    >
      <label htmlFor="delete-confirm-password" className="block text-[13.5px] font-medium">
        Enter your password to confirm
      </label>
      <div className="mt-1.5">
        <PwField
          id="delete-confirm-password"
          label="Current password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            setError(null);
          }}
          invalid={error !== null}
          autoComplete="current-password"
          autoFocus
          onEnter={() => void onConfirm()}
        />
        {error !== null && <FieldError>{error}</FieldError>}
      </div>
    </Modal>
  );
}
