'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { User, Palette, LogOut, ChevronDown, Smartphone, BookOpenCheck } from 'lucide-react';
import { Avatar, AppearanceDialog } from '@bookkeeprr/ui';
import { apiFetch } from '@/lib/api-fetch';
import { onMeChanged } from '@/lib/me-events';
import { selfAvatarEmail, selfAvatarVariant } from '@/lib/self-avatar';
import { avatarEmailFor } from '@/lib/avatar-email';
import { MobileAppDialog } from '@/components/shell/MobileAppDialog';

type Me = {
  id: number;
  username: string;
  email?: string | null;
  displayName?: string | null;
  role: 'admin' | 'user';
  avatarUrl?: string | null;
  authSource?: 'local' | 'oidc' | 'forward_auth';
} | null;

const itemCls =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[14.5px] text-foreground hover:bg-[var(--color-hover)]';

export function AccountMenu(): React.JSX.Element | null {
  const [me, setMe] = useState<Me>(null);
  const [open, setOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback((isCancelled: () => boolean = () => false) => {
    apiFetch('/api/auth/me')
      .then(async (r) =>
        r.ok ? ((await r.json().catch(() => null)) as { user: Me } | null) : null,
      )
      .then((j) => {
        if (!isCancelled() && j !== null) setMe(j.user ?? null);
      })
      .catch(() => {
        /* no-auth: hide */
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    load(() => cancelled);
    // The Profile page announces name / email / photo changes.
    const off = onMeChanged(() => load(() => cancelled));
    return () => {
      cancelled = true;
      off();
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent): void {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function logout(): Promise<void> {
    setLoggingOut(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.href = '/login';
    }
  }

  if (me === null) return null;

  const email = selfAvatarEmail(me);
  const variant = selfAvatarVariant(me);
  const shownName = me.displayName?.trim() || me.username;
  const firstName = shownName.split(/[\s._-]+/)[0] ?? shownName;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-11 items-center gap-2.5 rounded-xl pl-1 pr-2.5 transition hover:bg-[var(--color-hover)]"
      >
        <Avatar
          email={email}
          name={shownName}
          size={36}
          avatarUrl={me.avatarUrl}
          variant={variant}
        />
        <span className="hidden text-[14.5px] font-medium text-foreground sm:inline">
          {firstName}
        </span>
        <ChevronDown
          className={`size-3.5 text-muted-foreground transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-[268px] overflow-hidden rounded-xl border border-border bg-popover shadow-2xl"
        >
          <div className="flex items-center gap-3 border-b border-border p-4">
            <Avatar
              email={email}
              name={shownName}
              size={40}
              avatarUrl={me.avatarUrl}
              variant={variant}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15.5px] font-semibold text-foreground">
                {shownName}
              </div>
              {/* Your own sign-in email, shown plainly (only ever to yourself). */}
              <div
                data-testid="account-menu-email"
                className="truncate font-mono text-[12.5px] text-muted-foreground"
              >
                {avatarEmailFor(me) ?? me.username}
              </div>
              <span
                className={`mt-1.5 inline-flex rounded-full px-2 py-[3px] font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                  me.role === 'admin'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-[var(--color-elevated-2)] text-foreground'
                }`}
              >
                {me.role}
              </span>
            </div>
          </div>
          <div className="p-1.5">
            <Link
              href="/profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={itemCls}
            >
              <BookOpenCheck className="size-4 text-muted-foreground" aria-hidden /> Profile
            </Link>
            <Link
              href="/account"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={itemCls}
            >
              <User className="size-4 text-muted-foreground" aria-hidden /> Account settings
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setMobileOpen(true);
              }}
              className={itemCls}
            >
              <Smartphone className="size-4 text-muted-foreground" aria-hidden /> Mobile app
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setAppearanceOpen(true);
              }}
              className={itemCls}
            >
              <Palette className="size-4 text-muted-foreground" aria-hidden /> Appearance
            </button>
          </div>
          <div className="border-t border-border p-1.5">
            <button
              type="button"
              role="menuitem"
              disabled={loggingOut}
              onClick={() => void logout()}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[14.5px] text-[var(--color-err)] hover:bg-[var(--color-hover)]"
            >
              <LogOut className="size-4" aria-hidden /> {loggingOut ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        </div>
      )}
      <MobileAppDialog open={mobileOpen} onOpenChange={setMobileOpen} />
      {appearanceOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6"
          onClick={() => setAppearanceOpen(false)}
        >
          <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <AppearanceDialog open onOpenChange={setAppearanceOpen} />
          </div>
        </div>
      )}
    </div>
  );
}
