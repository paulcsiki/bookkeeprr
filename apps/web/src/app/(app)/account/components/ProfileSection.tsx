'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowUpRight, Lock, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { Avatar } from '@bookkeeprr/ui';
import { apiFetch } from '@/lib/api-fetch';
import { notifyMeChanged } from '@/lib/me-events';
import { selfAvatarEmail, selfAvatarVariant } from '@/lib/self-avatar';
import { isEmailLike } from '@/lib/avatar-email';
import { EMAIL_MAX_LENGTH, emailProblem, isValidEmail } from '@/lib/email';
import { isLocalAccount, useAccountMe, type AccountMe } from '../account-me';
import { Btn, Card, DangerButton, PageHead, Pill, Row, SaveBar, inputCls } from './ui';
import { DeleteAccountDialog } from './DeleteAccountDialog';

function signInMethod(me: AccountMe): string {
  if (me.authSource === 'oidc') return 'signs in with single sign-on';
  if (me.authSource === 'forward_auth') return 'signs in with reverse-proxy sign-in';
  return 'signs in with a password';
}

const READ_ONLY_CLS =
  'flex h-10 items-center truncate rounded-lg border border-border bg-[var(--color-elevated)] px-3 font-mono text-[13.5px] text-muted-foreground';

function memberSince(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

/** Account > Profile: identity, details and the delete-account card. */
export function ProfileSection(): React.JSX.Element {
  const { me, patchMe } = useAccountMe();
  const router = useRouter();
  const initialName = me.displayName ?? '';
  const initialEmail = me.email ?? '';
  const [displayName, setDisplayName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const local = me.authSource === 'local';
  // Local accounts sign in with their email (stored as the username). Legacy
  // local accounts with a plain sign-in name keep a separate, editable email.
  // SSO and proxy accounts show the email their provider sent.
  const legacyLocal = local && !isEmailLike(me.username);
  const emailDirty = legacyLocal && email.trim() !== initialEmail;
  const dirty = displayName !== initialName || emailDirty;
  const shownEmail = local ? me.username : (me.email ?? '');
  const name = displayName.trim() || me.username;

  async function readMessage(res: Response, fallback: string): Promise<string> {
    const b = (await res.json().catch(() => ({}))) as { message?: string };
    return b.message ?? fallback;
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await apiFetch('/api/auth/me/avatar', { method: 'POST', body: fd });
      if (!res.ok) {
        toast.error(await readMessage(res, `Upload failed (${res.status})`));
        return;
      }
      const b = (await res.json()) as { avatarUrl: string };
      patchMe({ avatarUrl: `${b.avatarUrl}?t=${Date.now()}` });
      notifyMeChanged();
      toast.success('Photo updated');
    } catch {
      toast.error('Upload failed. Please try again.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleRemove(): Promise<void> {
    setUploading(true);
    try {
      const res = await apiFetch('/api/auth/me/avatar', { method: 'DELETE' });
      if (!res.ok) {
        toast.error(await readMessage(res, `Remove failed (${res.status})`));
        return;
      }
      patchMe({ avatarUrl: null });
      notifyMeChanged();
    } catch {
      toast.error('Remove failed. Please try again.');
    } finally {
      setUploading(false);
    }
  }

  function discard(): void {
    setDisplayName(initialName);
    setEmail(initialEmail);
  }

  async function save(): Promise<void> {
    if (emailDirty && email.trim() !== '' && !isValidEmail(email)) {
      toast.error(emailProblem(email));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/me/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        // The email is only sent for legacy accounts, where it is editable.
        body: JSON.stringify(emailDirty ? { displayName, email: email.trim() } : { displayName }),
      });
      if (!res.ok) {
        toast.error(await readMessage(res, `Save failed (${res.status})`));
        return;
      }
      const nextName = displayName.trim();
      const nextEmail = email.trim();
      patchMe({
        displayName: nextName === '' ? null : nextName,
        ...(emailDirty ? { email: nextEmail === '' ? null : nextEmail } : {}),
      });
      setDisplayName(nextName);
      setEmail(nextEmail);
      notifyMeChanged();
      router.refresh();
      toast.success('Profile saved');
    } catch {
      toast.error('Save failed. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHead
        title="Profile"
        desc="How you show up to other people on this server and in the audit log."
      />
      <div className="flex flex-col gap-5">
        <section
          aria-label="Identity"
          className="flex flex-wrap items-center gap-5 rounded-2xl border border-border bg-card p-5"
        >
          <button
            type="button"
            className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            aria-label="Change photo"
          >
            <Avatar
              email={selfAvatarEmail(me)}
              name={name}
              size={88}
              avatarUrl={me.avatarUrl}
              variant={selfAvatarVariant(me)}
            />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[24px] font-semibold text-foreground">{name}</span>
              <Pill tone={me.role === 'admin' ? 'primary' : 'muted'}>
                {me.role === 'admin' ? 'Admin' : 'Member'}
              </Pill>
            </div>
            <div className="mt-0.5 font-mono text-[13px] text-muted-foreground">
              member since {memberSince(me.createdAt)} · {signInMethod(me)}
            </div>
          </div>
          <div className="flex gap-2">
            <Btn icon={Upload} disabled={uploading} onClick={() => fileInputRef.current?.click()}>
              {uploading ? 'Uploading...' : 'Upload photo'}
            </Btn>
            {me.avatarUrl !== null && (
              <Btn variant="ghost" disabled={uploading} onClick={() => void handleRemove()}>
                Remove
              </Btn>
            )}
          </div>
        </section>

        <Card title="Details">
          <Row
            label="Display name"
            htmlFor="profile-display-name"
            help={`What other members see, for example on the dashboard leaderboard and in household activity. Leave it empty and members see "Member ${me.id}" instead. Admins can see your email in Settings > Users.`}
          >
            <input
              id="profile-display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={me.username}
              maxLength={80}
              className={inputCls}
            />
          </Row>
          {legacyLocal ? (
            <>
              <Row label="Sign-in name" help="You sign in with this. Ask an admin to change it.">
                <div data-testid="profile-sign-in-name" className={READ_ONLY_CLS}>
                  {me.username}
                </div>
              </Row>
              <Row
                label="Email"
                htmlFor="profile-email"
                help="Picks your Gravatar photo. Not used to sign in."
              >
                <input
                  id="profile-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  maxLength={EMAIL_MAX_LENGTH}
                  className={inputCls}
                />
              </Row>
            </>
          ) : (
            <Row
              label="Email"
              help={
                local
                  ? 'You sign in with this, and it picks your Gravatar photo. Ask an admin to change it.'
                  : `Comes from your ${me.authSource === 'oidc' ? 'single sign-on' : 'reverse-proxy sign-in'} account. Used for your Gravatar photo.`
              }
            >
              <div data-testid="profile-email" className={READ_ONLY_CLS}>
                {shownEmail}
              </div>
            </Row>
          )}
        </Card>

        <DeleteAccountCard me={me} onDelete={() => setDeleteOpen(true)} />
      </div>

      <SaveBar dirty={dirty} saving={saving} onDiscard={discard} onSave={() => void save()} />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => void handleFileChange(e)}
      />
      <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
    </>
  );
}

/**
 * Delete account. The only enabled admin cannot delete themselves (the server
 * refuses too): nobody could manage bookkeeprr afterwards. SSO and proxy
 * accounts have no password to confirm with, so an admin removes them.
 */
export function DeleteAccountCard({
  me,
  onDelete,
}: {
  me: AccountMe;
  onDelete: () => void;
}): React.JSX.Element {
  if (me.soleAdmin) {
    return (
      <Card
        id="delete-account"
        testId="delete-account-card"
        title="Delete account"
        icon={Trash2}
        tone="danger"
        right={
          <Pill tone="muted" icon={Lock}>
            Not available
          </Pill>
        }
      >
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <ShieldCheck className="size-5 shrink-0 text-[var(--color-warn)]" aria-hidden />
          <p className="min-w-0 flex-1 text-[13.5px] text-muted-foreground">
            You&apos;re the only admin, so this account can&apos;t be deleted. Without it nobody
            could manage bookkeeprr. Make someone else an admin first.
          </p>
          <Link
            href="/settings/users"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-[var(--color-elevated)] px-3.5 text-[13.5px] font-medium text-foreground hover:bg-[var(--color-hover)]"
          >
            <ArrowUpRight className="size-4" aria-hidden />
            Manage users
          </Link>
        </div>
      </Card>
    );
  }
  if (!isLocalAccount(me)) {
    return (
      <Card
        id="delete-account"
        testId="delete-account-card"
        title="Delete account"
        icon={Trash2}
        tone="danger"
        desc={`Your account comes from ${me.authSource === 'forward_auth' ? 'reverse-proxy sign-in' : 'single sign-on'}, so an admin removes it in Settings > Users.`}
      />
    );
  }
  return (
    <Card
      id="delete-account"
      testId="delete-account-card"
      title="Delete account"
      icon={Trash2}
      tone="danger"
      desc="Removes your account, reading progress, bookmarks, goals and API keys. The library itself is not touched."
      right={<DangerButton onClick={onDelete}>Delete my account</DangerButton>}
    />
  );
}
