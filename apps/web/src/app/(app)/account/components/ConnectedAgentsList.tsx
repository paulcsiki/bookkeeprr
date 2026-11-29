'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, Plus, Trash2 } from 'lucide-react';
import { Skeleton, cn } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { RelativeTime } from '@/components/RelativeTime';
import { apiFetch } from '@/lib/api-fetch';
import { AccessBadge, BADGE, LinkButton, Notice, PANEL } from '@/components/agents/AgentPrimitives';
import { formatDateTime } from '@/lib/oauth-consent';

export type ConnectedAgent = {
  id: number;
  name: string;
  isManual: boolean;
  access: 'full' | 'read';
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};

export const AGENTS_KEY = ['account', 'agents'] as const;

/** Expiry closer than this gets a "Soon" badge. */
const SOON_MS = 2 * 24 * 60 * 60 * 1000;

// Desktop: a five-column table. Below 860px each row stacks into two columns
// (details on the left, Revoke pinned top-right) and the header row is hidden.
const ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-border px-3.5 py-3 text-sm first:border-t-0 min-[860px]:grid-cols-[minmax(0,2.2fr)_7rem_9rem_8rem_6.5rem]';

/** The caller's connected agents, with revoke. */
export function ConnectedAgentsList({
  onCreateToken,
}: {
  onCreateToken: () => void;
}): React.JSX.Element {
  const qc = useQueryClient();
  // The agent stays set while the dialog animates closed, so its name doesn't vanish.
  const [confirming, setConfirming] = useState<ConnectedAgent | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ask = (a: ConnectedAgent): void => {
    setConfirming(a);
    setConfirmOpen(true);
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: AGENTS_KEY,
    queryFn: async (): Promise<ConnectedAgent[]> => {
      const r = await apiFetch('/api/auth/me/agents');
      if (!r.ok) throw new Error('Failed to load agents');
      const body = (await r.json()) as { agents: ConnectedAgent[] };
      return body.agents;
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: number) => {
      const r = await apiFetch(`/api/auth/me/agents/${id}`, { method: 'DELETE' });
      // 404: already gone (expired or revoked elsewhere); the refetch drops it.
      if (!r.ok && r.status !== 404) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? 'Could not revoke the agent');
      }
    },
    onSuccess: () => {
      toast.success('Agent revoked');
      setConfirmOpen(false);
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: AGENTS_KEY });
    },
  });

  return (
    <section className={PANEL} aria-labelledby="connected-agents-title">
      <div className="flex flex-col items-start justify-between gap-4 min-[860px]:flex-row">
        <div>
          <h3 id="connected-agents-title" className="m-0 font-display text-base font-semibold">
            Connected agents
          </h3>
          <p className="mb-0 mt-1 text-[0.8125rem] text-muted-foreground">
            Agents stop working at their expiry date. Changing your password disconnects all of
            them.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={onCreateToken}>
          <Plus /> Create a token
        </Button>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading agents">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="grid grid-cols-[2fr_1fr_1fr] items-center gap-3 rounded-md border border-border px-3.5 py-3.5"
            >
              <Skeleton variant="line" width="70%" />
              <Skeleton variant="line" width="60%" />
              <Skeleton variant="line" width="50%" />
            </div>
          ))}
        </div>
      ) : isError || !data ? (
        <Notice tone="danger" role="alert">
          Could not load your agents. <LinkButton onClick={() => void refetch()}>Retry</LinkButton>
        </Notice>
      ) : data.length === 0 ? (
        <div className="flex flex-col items-center rounded-md border border-dashed border-border px-4 py-8 text-center">
          <div
            aria-hidden
            className="mb-3 grid size-[2.6rem] place-items-center rounded-full bg-secondary text-muted-foreground"
          >
            <Bot size={20} />
          </div>
          <p className="m-0 font-semibold">No agents connected</p>
          <p className="mb-0 mt-1 max-w-[26rem] text-[0.8125rem] text-muted-foreground">
            Follow the steps above, or create a token for an agent that runs without a browser.
          </p>
        </div>
      ) : (
        <div
          role="table"
          aria-label="Connected agents"
          className="flex flex-col overflow-hidden rounded-md border border-border"
        >
          <div
            role="row"
            className={cn(
              ROW,
              'hidden bg-background py-2 text-[0.6875rem] uppercase tracking-[0.06em] text-muted-foreground min-[860px]:grid',
            )}
          >
            <span role="columnheader">Agent</span>
            <span role="columnheader">Access</span>
            <span role="columnheader">Expires</span>
            <span role="columnheader">Last used</span>
            <span role="columnheader" className="sr-only">
              Actions
            </span>
          </div>
          {data.map((a) => (
            <AgentRow key={a.id} agent={a} onRevoke={() => ask(a)} />
          ))}
        </div>
      )}

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !revoke.isPending) setConfirmOpen(false);
        }}
      >
        <AlertDialogContent className="max-w-md rounded-xl bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words pr-6 font-display">
              Revoke {confirming?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              It stops working on its next request. To use it again you&apos;ll have to approve it
              again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={revoke.isPending}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={revoke.isPending}
              disabled={revoke.isPending}
              onClick={() => {
                if (confirming) revoke.mutate(confirming.id);
              }}
            >
              {!revoke.isPending && <Trash2 />} Revoke
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function AgentRow({
  agent: a,
  onRevoke,
}: {
  agent: ConnectedAgent;
  onRevoke: () => void;
}): React.JSX.Element {
  const soon = Date.parse(a.expiresAt) - Date.now() < SOON_MS;
  return (
    <div role="row" className={cn(ROW, 'hover:bg-hover')}>
      <span role="cell" className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden
          className="grid size-[1.9rem] flex-none place-items-center rounded-[0.45rem] bg-secondary text-primary"
        >
          <Bot size={15} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium" title={a.name}>
            {a.name}
          </span>
          <span className="font-mono text-[0.78rem] text-muted-foreground">
            {a.isManual ? 'created' : 'connected'}{' '}
            <RelativeTime date={a.createdAt} formatExact={formatDateTime} />
          </span>
        </span>
        {a.isManual && <span className={cn(BADGE, 'bg-accent text-muted-foreground')}>Manual</span>}
      </span>
      <span role="cell">
        <AccessBadge access={a.access} />
      </span>
      <span role="cell" className="font-mono text-[0.78rem] max-[859px]:col-start-1">
        <span className="text-muted-foreground min-[860px]:hidden">Expires </span>
        <RelativeTime date={a.expiresAt} formatExact={formatDateTime} />
        {soon && (
          <span className={cn(BADGE, 'ml-1.5 bg-warn font-sans text-warn-foreground')}>Soon</span>
        )}
      </span>
      <span
        role="cell"
        className="font-mono text-[0.78rem] text-muted-foreground max-[859px]:col-start-1"
      >
        <span className="min-[860px]:hidden">Last used </span>
        {a.lastUsedAt === null ? (
          <span>Never</span>
        ) : (
          <RelativeTime date={a.lastUsedAt} formatExact={formatDateTime} />
        )}
      </span>
      <span
        role="cell"
        className="flex justify-end max-[859px]:col-start-2 max-[859px]:row-start-1"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Revoke ${a.name}`}
          onClick={onRevoke}
          className="text-muted-foreground hover:text-err"
        >
          <Trash2 /> Revoke
        </Button>
      </span>
    </div>
  );
}
