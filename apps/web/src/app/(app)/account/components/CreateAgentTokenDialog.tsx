'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api-fetch';
import { expiryLabel, formatExpiryDate } from '@/lib/oauth-consent';
import { useCopyFeedback } from '@/lib/use-copy-feedback';
import {
  AccessChoices,
  CodeBlock,
  FIELD_LABEL,
  FullAccessWarning,
  Notice,
  Segmented,
} from '@/components/agents/AgentPrimitives';
import { AGENTS_KEY } from './ConnectedAgentsList';

type Days = 7 | 30 | 90;
type Access = 'full' | 'read';
type Created = { token: string; expiresAt: string };

const NAME_MAX = 100;

/** Where the flow is: filling the form, waiting on create, or showing the token. */
type Phase = 'form' | 'pending' | 'reveal';

/**
 * Mints a manual (headless) agent token. The token exists only in the inner
 * flow's component state (never in the TanStack mutation cache): it is shown
 * once, and every open starts a fresh flow, so a closed dialog can't show it
 * again. Radix unmounts the content after its exit animation.
 *
 * While create is pending the dialog can't be closed (the response would be
 * lost). On the reveal step an outside click doesn't close it either; Escape,
 * the X and Done still do.
 */
export function CreateAgentTokenDialog({
  open,
  onOpenChange,
  role,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: 'admin' | 'user';
}): React.JSX.Element {
  // A new flow (fresh state) on every open; adjusted during render so the
  // first open frame already has the new key.
  const [session, setSession] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  const [phase, setPhase] = useState<Phase>('form');
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setSession((n) => n + 1);
      setPhase('form');
    }
  }

  const change = (next: boolean): void => {
    if (!next && phase === 'pending') return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        className="max-w-md gap-5 rounded-xl bg-card"
        onInteractOutside={(e) => {
          if (phase !== 'form') e.preventDefault();
        }}
      >
        <TokenFlow key={session} role={role} onPhase={setPhase} onClose={() => change(false)} />
      </DialogContent>
    </Dialog>
  );
}

function TokenFlow({
  role,
  onPhase,
  onClose,
}: {
  role: 'admin' | 'user';
  onPhase: (p: Phase) => void;
  onClose: () => void;
}): React.JSX.Element {
  const qc = useQueryClient();
  const { copied, failed, copy } = useCopyFeedback();
  const [name, setName] = useState('');
  const [days, setDays] = useState<Days>(30);
  const [access, setAccess] = useState<Access>('read');
  const [touched, setTouched] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const create = useMutation({
    // The response carries the secret: keep it out of the mutation cache.
    // The token goes straight to component state and the mutation resolves
    // with nothing; gcTime 0 drops the mutation as soon as it is unobserved.
    gcTime: 0,
    mutationFn: async (): Promise<void> => {
      const r = await apiFetch('/api/auth/me/agents/manual-token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), days, access }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? `Request failed (${r.status})`);
      }
      const res = (await r.json()) as Created;
      setCreated({ token: res.token, expiresAt: res.expiresAt });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: AGENTS_KEY });
    },
  });

  const phase: Phase = created !== null ? 'reveal' : create.isPending ? 'pending' : 'form';
  useEffect(() => {
    onPhase(phase);
  }, [phase, onPhase]);

  const nameMissing = name.trim() === '';
  const showNameError = touched && nameMissing;

  function submit(e: React.FormEvent): void {
    e.preventDefault();
    setTouched(true);
    if (nameMissing || create.isPending) return;
    create.mutate();
  }

  if (created !== null) {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="pr-6 font-display">Copy your token now</DialogTitle>
          <DialogDescription>
            This is the only time it&apos;s shown. It works until{' '}
            <span className="font-mono text-foreground">
              {formatExpiryDate(new Date(created.expiresAt))}
            </span>
            .
          </DialogDescription>
        </DialogHeader>
        <CodeBlock
          text={created.token}
          done={copied === 'token'}
          failed={failed === 'token'}
          copyLabel="Copy token"
          onCopy={() => copy('token', created.token)}
          className="py-3.5 text-[0.85rem]"
        />
        <Notice tone="warn" role="note" icon={<AlertTriangle size={15} />}>
          Anyone with this token can act as you. Store it in your agent&apos;s config, not in chat.
        </Notice>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="pr-6 font-display">Create a token</DialogTitle>
        <DialogDescription>
          For agents that run on a server without a browser to sign in with.
        </DialogDescription>
      </DialogHeader>

      <div>
        <label className={FIELD_LABEL} htmlFor="agent-token-name">
          Name
        </label>
        <Input
          id="agent-token-name"
          autoFocus
          placeholder="e.g. homelab Hermes"
          value={name}
          maxLength={NAME_MAX}
          aria-invalid={showNameError}
          aria-describedby={showNameError ? 'agent-token-name-error' : undefined}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
          disabled={create.isPending}
          className={cn(showNameError && 'border-destructive')}
        />
        {showNameError && (
          <p id="agent-token-name-error" className="mb-0 mt-1.5 text-[0.78rem] text-err">
            Give the token a name so you can recognise it later.
          </p>
        )}
      </div>

      <div>
        <span className={FIELD_LABEL}>Expires after</span>
        <Segmented<Days>
          label="Duration"
          value={days}
          onChange={setDays}
          options={([7, 30, 90] as const).map((d) => ({
            value: d,
            label: `${d} days`,
            disabled: create.isPending,
          }))}
        />
        <p className="mb-0 mt-1.5 text-[0.78rem] text-muted-foreground">
          Ends <span className="font-mono text-foreground">{expiryLabel(days, new Date())}</span>
        </p>
      </div>

      <div>
        <span className={FIELD_LABEL}>Access</span>
        <AccessChoices
          value={access}
          onChange={setAccess}
          disabled={create.isPending}
          order={['read', 'full']}
        />
      </div>

      {access === 'full' && <FullAccessWarning role={role} />}

      {create.isError && (
        <Notice tone="danger" role="alert">
          Could not create the token: {create.error.message}
        </Notice>
      )}

      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={create.isPending} disabled={create.isPending}>
          {create.isPending ? 'Creating' : 'Create token'}
        </Button>
      </DialogFooter>
    </form>
  );
}
