'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import type { UserView } from './UsersList';

type Props = {
  target: UserView | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
};

export function ResetPasswordDialog({ target, onClose, onDone }: Props): React.JSX.Element {
  const [newPassword, setNewPassword] = useState('');
  const [pending, setPending] = useState(false);

  async function onConfirm(): Promise<void> {
    if (target === null) return;
    setPending(true);
    try {
      const r = await apiFetch(`/api/users/${target.id}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ newPassword, mustChangePassword: true }),
      });
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Could not reset the password'));
        return;
      }
      toast.success('Password reset; user must change on next login');
      setNewPassword('');
      onClose();
      await onDone();
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reset password for {target?.username}</AlertDialogTitle>
          <AlertDialogDescription>
            Sets a new temporary password and forces the user to change it on next login. They are
            signed out everywhere (web sessions, mobile apps and AI agents) and their calendar feed
            link is replaced, so calendar apps need the new link. Personal API keys are not revoked.
            Resetting your own password keeps this browser signed in.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="my-3">
          <Field label="New password" htmlFor="new-pw" required hint="Minimum 8 characters.">
            <Input
              id="new-pw"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              autoComplete="new-password"
            />
          </Field>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} disabled={pending || newPassword.length < 8}>
            {pending ? 'Resetting...' : 'Reset password'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
