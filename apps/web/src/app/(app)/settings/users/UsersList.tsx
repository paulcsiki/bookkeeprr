'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, colorFromSeed } from '@bookkeeprr/ui';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage, readJson } from '@/lib/api-error';
import { buttonVariants } from '@/components/ui/button';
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
import { RelativeTime } from '@/components/RelativeTime';
import { StatusPill } from '@/components/settings/ui';
import { RowContextMenu, type RowMenuItem } from '@/components/ui/row-context-menu';
import { cn } from '@/lib/utils';
import { ResetPasswordDialog } from './ResetPasswordDialog';

export type UserView = {
  id: number;
  username: string;
  displayName: string | null;
  /** Custom avatar URL, or null to fall back to Gravatar/initials. */
  avatarUrl: string | null;
  role: 'admin' | 'user';
  mustChangePassword: boolean;
  disabled: boolean;
  authSource: 'local' | 'oidc' | 'forward_auth';
  /** When two-factor was turned on; null when it is off. */
  totpEnabledAt?: string | null;
  createdAt: string;
  lastLoginAt: string | null;
};

const SOURCE: Record<UserView['authSource'], string> = {
  local: 'Password',
  oidc: 'Single sign-on',
  forward_auth: 'Reverse-proxy sign-in',
};

const COLS = 'md:grid-cols-[minmax(0,1fr)_140px_90px_150px_130px_44px]';

export function UsersList({
  initial,
  currentUserId,
}: {
  initial: UserView[];
  currentUserId: number;
}): React.JSX.Element {
  const [users, setUsers] = useState<UserView[]>(initial);
  const [resetTarget, setResetTarget] = useState<UserView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserView | null>(null);
  const [totpTarget, setTotpTarget] = useState<UserView | null>(null);
  const [menu, setMenu] = useState<number | null>(null);

  const activeAdmins = users.filter((u) => u.role === 'admin' && !u.disabled).length;

  async function refresh(): Promise<void> {
    const r = await apiFetch('/api/users');
    if (r.ok) {
      const body = await readJson<{ users?: UserView[] }>(r);
      if (Array.isArray(body?.users)) setUsers(body.users);
    }
  }

  async function patch(id: number, body: Record<string, unknown>): Promise<void> {
    const r = await apiFetch(`/api/users/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      toast.error(await errorMessage(r, 'Could not update the user'));
      return;
    }
    toast.success('Updated');
    await refresh();
  }

  async function resetTwoFactor(u: UserView): Promise<void> {
    const r = await apiFetch(`/api/users/${u.id}/reset-two-factor`, { method: 'POST' });
    if (!r.ok) {
      toast.error(await errorMessage(r, 'Could not reset two-factor'));
      return;
    }
    toast.success(`Two-factor is off for ${u.displayName ?? u.username}`);
    await refresh();
  }

  async function unlockSignIn(u: UserView): Promise<void> {
    const r = await apiFetch(`/api/users/${u.id}/unlock-sign-in`, { method: 'POST' });
    if (!r.ok) {
      toast.error(await errorMessage(r, 'Could not unlock sign-in'));
      return;
    }
    const body = await readJson<{ wasLocked?: boolean }>(r);
    toast.success(
      body?.wasLocked === true
        ? `${u.displayName ?? u.username} can sign in again`
        : `${u.displayName ?? u.username} was not locked out`,
    );
  }

  async function del(id: number): Promise<void> {
    const r = await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
    if (!r.ok) {
      toast.error(await errorMessage(r, 'Could not delete the user'));
      return;
    }
    toast.success('Deleted');
    await refresh();
  }

  return (
    <>
      {/* Not overflow-hidden: the row menus must be able to overhang the card. */}
      <section className="rounded-2xl border border-border bg-card">
        <div
          className={cn(
            'hidden gap-4 rounded-t-2xl border-b border-border bg-elevated px-5 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground md:grid',
            COLS,
          )}
        >
          <span>Email</span>
          <span>Signs in with</span>
          <span>Role</span>
          <span>Status</span>
          <span>Last sign-in</span>
          <span className="sr-only">Actions</span>
        </div>
        {users.length === 0 && (
          <div className="px-5 py-8 text-center text-[14px] text-muted-foreground">
            No users found.
          </div>
        )}
        <div className="divide-y divide-border">
          {users.map((u) => {
            const you = u.id === currentUserId;
            const lastAdmin = u.role === 'admin' && !u.disabled && activeAdmins === 1;
            const lockHint = you ? "That's you" : lastAdmin ? 'Only admin left' : undefined;
            const name = u.displayName ?? u.username;
            // One list feeds both the ellipsis menu and the right-click menu.
            const items: RowMenuItem[] = [
              // Only password accounts have a password to reset, and
              // only they are rate limited at sign-in.
              ...(u.authSource === 'local'
                ? [
                    { label: 'Reset password', onSelect: () => setResetTarget(u) },
                    { label: 'Unlock sign-in', onSelect: () => void unlockSignIn(u) },
                  ]
                : []),
              ...(u.totpEnabledAt != null && !you
                ? [{ label: 'Reset two-factor', onSelect: () => setTotpTarget(u) }]
                : []),
              {
                label: u.role === 'admin' ? 'Make regular user' : 'Make admin',
                disabled: you || lastAdmin,
                hint: lockHint,
                onSelect: () => void patch(u.id, { role: u.role === 'admin' ? 'user' : 'admin' }),
              },
              {
                label: u.disabled ? 'Enable' : 'Disable',
                disabled: you || lastAdmin,
                hint: lockHint,
                onSelect: () => void patch(u.id, { disabled: !u.disabled }),
              },
              {
                label: 'Delete user',
                danger: true,
                sep: true,
                disabled: you || lastAdmin,
                hint: lockHint,
                onSelect: () => setDeleteTarget(u),
              },
            ];
            return (
              <RowContextMenu key={u.id} items={items} label={`Actions for ${name}`}>
                <div
                  data-testid={`user-row-${u.username}`}
                  className={cn(
                    'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5',
                    COLS,
                  )}
                >
                  <div
                    className={cn('flex min-w-0 items-center gap-3', u.disabled && 'opacity-60')}
                  >
                    <Avatar
                      email={u.username}
                      name={name}
                      size={36}
                      avatarUrl={u.avatarUrl}
                      variant={colorFromSeed(u.username)}
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[14.5px] font-semibold text-foreground">
                        <span className="truncate">{name}</span>
                        {you && <StatusPill tone="muted">You</StatusPill>}
                      </div>
                      <div className="truncate font-mono text-[12px] text-muted-foreground">
                        {u.username}
                      </div>
                      {/* Compact facts for narrow screens, where the columns are hidden. */}
                      <div className="mt-1.5 flex flex-wrap gap-1.5 md:hidden">
                        <RolePill role={u.role} />
                        <StatusPills u={u} />
                      </div>
                    </div>
                  </div>
                  <span className="hidden text-[13.5px] text-muted-foreground md:block">
                    {SOURCE[u.authSource]}
                  </span>
                  <span className="hidden md:block">
                    <RolePill role={u.role} />
                  </span>
                  <span className="hidden flex-wrap gap-1 md:flex">
                    <StatusPills u={u} />
                  </span>
                  <span className="hidden truncate font-mono text-[12.5px] text-muted-foreground md:block">
                    {u.lastLoginAt != null ? <RelativeTime date={u.lastLoginAt} /> : 'Never'}
                  </span>
                  <RowMenu
                    name={name}
                    open={menu === u.id}
                    onOpenChange={(o) => setMenu(o ? u.id : null)}
                    items={items}
                  />
                </div>
              </RowContextMenu>
            );
          })}
        </div>
      </section>

      <ResetPasswordDialog
        target={resetTarget}
        onClose={() => setResetTarget(null)}
        onDone={refresh}
      />

      <AlertDialog open={totpTarget !== null} onOpenChange={(o) => !o && setTotpTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Reset two-factor for &quot;{totpTarget?.username}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Use this when they lost their authenticator and recovery codes. Two-factor is turned
              off, so they sign in with their password alone and can set it up again from Account
              &gt; Security.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = totpTarget;
                setTotpTarget(null);
                if (target) void resetTwoFactor(target);
              }}
            >
              Reset two-factor
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-err" aria-hidden />
              Delete user &quot;{deleteTarget?.username}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => {
                const target = deleteTarget;
                setDeleteTarget(null);
                if (target) void del(target.id);
              }}
            >
              Delete user
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function RolePill({ role }: { role: UserView['role'] }): React.JSX.Element {
  return role === 'admin' ? (
    <StatusPill tone="primary">Admin</StatusPill>
  ) : (
    <StatusPill tone="muted">User</StatusPill>
  );
}

function StatusPills({ u }: { u: UserView }): React.JSX.Element {
  return (
    <>
      {u.disabled && <StatusPill tone="muted">Disabled</StatusPill>}
      {u.mustChangePassword && <StatusPill tone="warn">Must change password</StatusPill>}
      {!u.disabled && !u.mustChangePassword && <StatusPill tone="ok">Active</StatusPill>}
    </>
  );
}

/** Per-row "more" menu: closes on outside click, Escape, or after picking an item. */
function RowMenu({
  name,
  open,
  onOpenChange,
  items,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: RowMenuItem[];
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent): void {
      if (!ref.current?.contains(e.target as Node)) onOpenChange(false);
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onOpenChange(false);
    }
    document.addEventListener('click', onDoc, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={ref} className="relative justify-self-end">
      <button
        type="button"
        aria-label={`Actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground"
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`Actions for ${name}`}
          className="absolute right-0 top-full z-30 mt-1 w-60 rounded-xl border border-border bg-popover p-1.5 shadow-2xl"
        >
          {items.map((it) => (
            <div key={it.label}>
              {it.sep && <div className="my-1 h-px bg-border" />}
              <button
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  onOpenChange(false);
                  it.onSelect?.();
                }}
                className={cn(
                  'flex h-9 w-full items-center justify-between gap-2.5 rounded-lg px-2.5 text-left text-[14px] hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40',
                  it.danger && !it.disabled ? 'text-err' : 'text-foreground',
                )}
              >
                {it.label}
                {it.hint && it.disabled && (
                  <span className="text-[11.5px] text-muted-foreground">{it.hint}</span>
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
