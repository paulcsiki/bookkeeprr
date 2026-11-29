import { useRef, useState } from 'react';
import { View } from 'react-native';
import {
  KeyRound,
  LockOpen,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
} from 'lucide-react-native';
import { AdaptiveSheet, Banner, ListGroup, ListRow, useKitPlatform } from '@/components/kit';
import { useUpdateUser, useDeleteUser, useUnlockUserSignIn } from '@/api/hooks';
import { ApiError } from '@/api/client';
import type { UserRow } from '@/api/schemas';
import { ConfirmSheet } from '@/features/settings/server/ConfirmSheet';
import { useIsOnline } from '@/features/system/online';
import { MODAL_HANDOFF_MS } from '@/features/series/sheets';
import { ResetPasswordSheet } from './ResetPasswordSheet';

/** Why the server would refuse a destructive change to this user, if it would. */
export function lockedReason(user: UserRow, selfId: number | null, activeAdmins: number) {
  if (user.id === selfId) return "That's you";
  if (user.role === 'admin' && !user.disabled && activeAdmins <= 1) return 'Only admin left';
  return undefined;
}

type View_ = 'menu' | 'reset' | 'delete' | 'none';

/**
 * Per-user actions (design "User actions"): reset password, unlock sign-in
 * (password accounts), make member / admin, enable / disable, delete. Actions
 * the server refuses (your own account, the last active admin) stay in the list
 * with the reason instead of vanishing. Reset password and delete are sheets of
 * their own, so a delete is a confirm and never one tap. Server 409s carry a
 * `message`, which is shown at the top of the list.
 */
export function UserActionsSheet({
  user,
  selfId,
  activeAdmins,
  open,
  onDone,
}: {
  user: UserRow;
  selfId: number | null;
  activeAdmins: number;
  open: boolean;
  onDone: () => void;
}) {
  const update = useUpdateUser();
  const remove = useDeleteUser();
  const unlock = useUnlockUserSignIn();
  const online = useIsOnline();
  const [view, setView] = useState<View_>('menu');
  const ios = useKitPlatform() === 'ios';
  const handoff = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Swap the open sheet. iOS cannot present a modal while another is still
   * being dismissed (the second one silently never shows), so close first and
   * present the next one once the first has gone.
   */
  function switchTo(next: View_) {
    if (!ios) {
      setView(next);
      return;
    }
    setView('none');
    if (handoff.current) clearTimeout(handoff.current);
    handoff.current = setTimeout(() => setView(next), MODAL_HANDOFF_MS);
  }
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const name = user.displayName?.trim() || user.username;
  const locked = lockedReason(user, selfId, activeAdmins);
  const offline = online ? undefined : 'Needs connection';
  const busy = update.isPending || remove.isPending || unlock.isPending;

  function messageFor(e: unknown, fallback: string): string {
    return e instanceof ApiError
      ? ((e.body as { message?: string })?.message ?? fallback)
      : fallback;
  }
  function close() {
    if (handoff.current) clearTimeout(handoff.current);
    setView('menu');
    setErr(null);
    setNotice(null);
    onDone();
  }

  async function unlockSignIn() {
    setErr(null);
    setNotice(null);
    try {
      const r = await unlock.mutateAsync(user.id);
      setNotice(r.wasLocked ? `${name} can sign in again.` : `${name} was not locked out.`);
    } catch (e) {
      setErr(messageFor(e, 'Could not unlock sign-in'));
    }
  }
  async function toggleRole() {
    setErr(null);
    try {
      await update.mutateAsync({ id: user.id, role: user.role === 'admin' ? 'user' : 'admin' });
      close();
    } catch (e) {
      setErr(messageFor(e, 'Could not change role'));
    }
  }
  async function toggleDisabled() {
    setErr(null);
    try {
      await update.mutateAsync({ id: user.id, disabled: !user.disabled });
      close();
    } catch (e) {
      setErr(messageFor(e, 'Could not update user'));
    }
  }
  async function onDelete() {
    setErr(null);
    try {
      await remove.mutateAsync(user.id);
      close();
    } catch (e) {
      switchTo('menu');
      setErr(messageFor(e, 'Could not delete user'));
    }
  }

  return (
    <>
      <AdaptiveSheet
        testID={`user-actions-sheet-${user.id}`}
        open={open && view === 'menu'}
        onClose={close}
        label="User actions"
        title={name}
        sub={user.username}
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 12 }}>
          {err ? (
            <Banner tone="err" testID="user-actions-error">
              {err}
            </Banner>
          ) : null}
          {notice ? (
            <Banner tone="info" testID="user-actions-notice">
              {notice}
            </Banner>
          ) : null}
          <ListGroup first>
            {/* Only password accounts have a password to reset (the server
                refuses single sign-on and reverse-proxy accounts), and only
                they are rate limited at sign-in. */}
            {user.source === 'local' ? (
              <ListRow
                testID="ua-reset"
                icon={KeyRound}
                label="Reset password"
                {...(offline ? { disabledReason: offline } : {})}
                onPress={() => switchTo('reset')}
              />
            ) : null}
            {user.source === 'local' ? (
              <ListRow
                testID="ua-unlock"
                icon={LockOpen}
                label="Unlock sign-in"
                {...(offline ? { disabledReason: offline } : {})}
                onPress={() => {
                  if (!busy) void unlockSignIn();
                }}
              />
            ) : null}
            <ListRow
              testID="ua-role"
              icon={user.role === 'admin' ? UserCog : ShieldCheck}
              label={user.role === 'admin' ? 'Make member' : 'Make admin'}
              {...(locked || offline ? { disabledReason: (locked ?? offline)! } : {})}
              onPress={() => {
                if (!busy) void toggleRole();
              }}
            />
            <ListRow
              testID="ua-disabled"
              icon={user.disabled ? UserCheck : UserX}
              label={user.disabled ? 'Enable' : 'Disable'}
              {...(locked || offline ? { disabledReason: (locked ?? offline)! } : {})}
              onPress={() => {
                if (!busy) void toggleDisabled();
              }}
            />
            <ListRow
              testID="ua-delete"
              icon={Trash2}
              danger
              label="Delete user"
              {...(locked || offline ? { disabledReason: (locked ?? offline)! } : {})}
              onPress={() => switchTo('delete')}
            />
          </ListGroup>
        </View>
      </AdaptiveSheet>
      <ResetPasswordSheet
        user={user}
        open={open && view === 'reset'}
        onClose={() => switchTo('menu')}
        onDone={close}
      />
      <ConfirmSheet
        testID="ua-delete-sheet"
        open={open && view === 'delete'}
        title={`Delete ${name}?`}
        sub="Their reading progress, bookmarks and goals are deleted too. This can't be undone."
        action="Delete user"
        busy={remove.isPending}
        onClose={() => switchTo('menu')}
        onConfirm={() => void onDelete()}
      />
    </>
  );
}
