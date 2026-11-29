'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  HelpCircle,
  Laptop,
  LogOut,
  QrCode,
  Smartphone,
  Tablet,
  type LucideIcon,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { userAgentLabel, type UaLabel } from '@/lib/user-agent-label';
import { MobileAppDialog } from '@/components/shell/MobileAppDialog';
import { RelativeTime } from '@/components/RelativeTime';
import { Btn, Card, DangerButton, Modal, PageHead, Pill } from './ui';

type SessionEntry = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  userAgent: string | null;
  ipAddress: string | null;
  current: boolean;
};

type PhoneEntry = {
  id: number;
  label: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  current: boolean;
};

const KIND_ICON: Record<UaLabel['kind'], LucideIcon> = {
  desktop: Laptop,
  phone: Smartphone,
  tablet: Tablet,
  unknown: HelpCircle,
};

/** Account > Devices: every signed-in browser, plus pairing a phone. */
export function SessionsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['sessions'],
    queryFn: async () => {
      const r = await apiFetch('/api/auth/sessions');
      if (!r.ok) throw new Error('Failed to load sessions');
      const body = (await r.json()) as { sessions: SessionEntry[] };
      return body.sessions;
    },
  });

  const phones = useQuery({
    queryKey: ['mobile-devices'],
    queryFn: async () => {
      const r = await apiFetch('/api/auth/devices');
      if (!r.ok) throw new Error('Failed to load paired phones');
      const body = (await r.json()) as { devices: PhoneEntry[] };
      return body.devices;
    },
  });

  const revokePhone = useMutation({
    mutationFn: async (p: PhoneEntry) => {
      const r = await apiFetch(`/api/auth/devices/${p.id}`, { method: 'DELETE' });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? 'Could not sign that phone out');
      }
      return p;
    },
    onSuccess: (p) => {
      toast.success(`Signed out ${p.label ?? 'the phone'}`);
      void qc.invalidateQueries({ queryKey: ['mobile-devices'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  async function revokeOne(id: string): Promise<void> {
    const r = await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as { message?: string };
      throw new Error(body.message ?? 'Could not sign that device out');
    }
  }

  const revoke = useMutation({
    mutationFn: async (s: SessionEntry) => {
      await revokeOne(s.id);
      return s;
    },
    onSuccess: (s) => {
      toast.success(`Signed out ${userAgentLabel(s.userAgent).name}`);
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const others = (data ?? []).filter((s) => !s.current);

  const revokeOthers = useMutation({
    mutationFn: async () => {
      for (const s of others) await revokeOne(s.id);
      return others.length;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? 'Signed out 1 other device' : `Signed out ${n} other devices`);
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['sessions'] }),
  });

  async function signOutEverywhere(): Promise<void> {
    setSigningOutAll(true);
    try {
      const r = await apiFetch('/api/auth/logout/all', { method: 'POST' });
      if (!r.ok) {
        toast.error('Could not sign out everywhere');
        return;
      }
      window.location.href = '/login';
    } finally {
      setSigningOutAll(false);
    }
  }

  return (
    <>
      <PageHead
        title="Devices"
        desc="Every browser and phone you're signed in on. Signing a device out takes effect immediately."
        actions={
          <>
            <Btn icon={QrCode} onClick={() => setMobileOpen(true)}>
              Connect a phone
            </Btn>
            <Btn
              icon={LogOut}
              disabled={others.length === 0 || revokeOthers.isPending}
              onClick={() => revokeOthers.mutate()}
            >
              Sign out others
            </Btn>
          </>
        }
      />

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : isError ? (
        <p className="text-sm text-[var(--color-err)]">Could not load your devices.</p>
      ) : (
        <section
          aria-label="Signed-in devices"
          className="overflow-hidden rounded-2xl border border-border bg-card"
        >
          {(data ?? []).length === 0 && (
            <p className="px-5 py-6 text-sm text-muted-foreground">No active sessions found.</p>
          )}
          {(data ?? []).map((s) => {
            const label = userAgentLabel(s.userAgent);
            const Icon = KIND_ICON[label.kind];
            return (
              <div
                key={s.id}
                data-testid="session-row"
                className="flex flex-wrap items-center gap-4 border-t border-border px-5 py-4 first:border-t-0"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-[var(--color-elevated)] text-muted-foreground">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-foreground">{label.name}</span>
                    {s.current && <Pill tone="primary">This device</Pill>}
                  </div>
                  <div
                    className="mt-0.5 truncate font-mono text-[12.5px] text-muted-foreground"
                    title={s.userAgent ?? undefined}
                  >
                    {s.ipAddress ?? 'unknown address'} · session {s.id}
                  </div>
                </div>
                {s.current ? (
                  <span className="font-mono text-[12.5px] text-[var(--color-ok)]">Active now</span>
                ) : (
                  <span className="font-mono text-[12.5px] text-muted-foreground">
                    <RelativeTime date={s.lastSeenAt} />
                  </span>
                )}
                {!s.current && (
                  <Btn
                    disabled={revoke.isPending && revoke.variables?.id === s.id}
                    onClick={() => revoke.mutate(s)}
                    aria-label={`Sign out ${label.name}`}
                  >
                    Sign out
                  </Btn>
                )}
              </div>
            );
          })}
        </section>
      )}

      <h2 className="mt-8 mb-3 font-display text-lg font-semibold text-foreground">
        Paired phones
      </h2>
      {phones.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : phones.isError ? (
        <p className="text-sm text-[var(--color-err)]">Could not load your paired phones.</p>
      ) : (
        <section
          aria-label="Paired phones"
          className="overflow-hidden rounded-2xl border border-border bg-card"
        >
          {(phones.data ?? []).length === 0 && (
            <p className="px-5 py-6 text-sm text-muted-foreground">
              No phone is signed in to the mobile app.
            </p>
          )}
          {(phones.data ?? []).map((p) => {
            // The label is either a device name the app sent ("Pixel 8") or,
            // for older tokens, a user-agent string: show a name as-is.
            const raw = p.label?.trim() ?? '';
            const name =
              raw === ''
                ? 'Mobile app'
                : /[A-Za-z]+\/\d/.test(raw)
                  ? userAgentLabel(raw).name
                  : raw.slice(0, 64);
            return (
              <div
                key={p.id}
                data-testid="phone-row"
                className="flex flex-wrap items-center gap-4 border-t border-border px-5 py-4 first:border-t-0"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-[var(--color-elevated)] text-muted-foreground">
                  <Smartphone className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-foreground">{name}</span>
                    {p.current && <Pill tone="primary">This device</Pill>}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[12.5px] text-muted-foreground">
                    paired <RelativeTime date={p.createdAt} />
                  </div>
                </div>
                <span className="font-mono text-[12.5px] text-muted-foreground">
                  {p.lastUsedAt !== null ? <RelativeTime date={p.lastUsedAt} /> : 'Not used yet'}
                </span>
                <Btn
                  disabled={revokePhone.isPending && revokePhone.variables?.id === p.id}
                  onClick={() => revokePhone.mutate(p)}
                  aria-label={`Sign out ${name}`}
                >
                  Sign out
                </Btn>
              </div>
            );
          })}
        </section>
      )}

      <div className="mt-5">
        <Card
          title="Sign out everywhere"
          desc="Ends every browser session, including this one, signs out the mobile app and every paired device, and disconnects your AI agents. It also replaces your calendar feed link, so calendar subscriptions must be re-added. Use it if you think someone else has your password."
          icon={LogOut}
          tone="danger"
          right={
            <DangerButton onClick={() => setConfirmAll(true)}>Sign out everywhere</DangerButton>
          }
        />
      </div>

      <Modal
        open={confirmAll}
        onOpenChange={setConfirmAll}
        icon={LogOut}
        tone="danger"
        title="Sign out everywhere?"
        sub="Every browser is signed out, including this one, along with the mobile app on every paired device and every AI agent you connected. Pairing codes not used yet stop working. Personal API keys keep working. Your calendar feed link is replaced, so re-add any calendar subscriptions. You'll need to sign in again."
        width={440}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setConfirmAll(false)}>
              Cancel
            </Btn>
            <DangerButton disabled={signingOutAll} onClick={() => void signOutEverywhere()}>
              {signingOutAll ? 'Signing out...' : 'Sign out everywhere'}
            </DangerButton>
          </>
        }
      />

      <MobileAppDialog open={mobileOpen} onOpenChange={setMobileOpen} />
    </>
  );
}
