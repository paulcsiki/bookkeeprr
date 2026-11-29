'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Copy, Key, KeyRound, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { RelativeTime } from '@/components/RelativeTime';
import { Btn, DangerButton, FieldError, Modal, PageHead, inputCls } from './ui';

type ApiKey = {
  id: number;
  name: string;
  keyPrefix: string;
  createdAt: string | number;
  lastUsedAt: string | number | null;
};

type GeneratedKey = {
  id: number;
  name: string;
  keyPrefix: string;
  plaintext: string;
};

function formatDate(val: string | number): string {
  return new Date(val).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

const GRID = 'md:grid-cols-[minmax(0,1fr)_170px_150px_100px]';

/** Account > API keys: personal keys for scripts and tools. */
export function ApiKeysSection(): React.JSX.Element {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoadError(false);
    setKeys(null);
    try {
      const r = await apiFetch('/api/auth/me/api-keys');
      const j = r.ok ? ((await r.json()) as { keys?: unknown }) : null;
      if (j === null || !Array.isArray(j.keys)) throw new Error(`HTTP ${r.status}`);
      setKeys(j.keys as ApiKey[]);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(k: ApiKey): Promise<void> {
    const r = await apiFetch(`/api/auth/me/api-keys/${k.id}`, { method: 'DELETE' }).catch(
      () => null,
    );
    if (r === null || !r.ok) {
      toast.error(`Could not revoke ${k.name}`);
      return;
    }
    setKeys((prev) => prev?.filter((x) => x.id !== k.id) ?? null);
    setRevoking(null);
    toast.success(`Revoked ${k.name}`);
  }

  const newKeyButton = (
    <Btn variant="primary" icon={Plus} onClick={() => setCreateOpen(true)}>
      New key
    </Btn>
  );

  return (
    <>
      <PageHead
        title="API keys"
        desc="Personal keys for scripts and tools that act as you. Treat them like passwords."
        actions={newKeyButton}
      />

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-5 py-4"
        >
          <AlertTriangle className="size-5 shrink-0 text-[var(--color-err)]" aria-hidden />
          <p className="min-w-0 flex-1 text-[14px] text-foreground">Could not load API keys.</p>
          <Btn onClick={() => void load()}>Try again</Btn>
        </div>
      ) : keys === null ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : keys.length === 0 ? (
        <div className="grid min-h-[300px] place-items-center rounded-2xl border border-dashed border-border p-8 text-center">
          <div className="max-w-[380px]">
            <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl border border-border bg-[var(--color-elevated)] text-muted-foreground">
              <KeyRound className="size-6" aria-hidden />
            </span>
            <div className="font-display text-[19px] font-semibold text-foreground">
              No API keys yet
            </div>
            <p className="mt-1.5 text-[14px] text-muted-foreground">
              Create one for a script or app that needs to read or change your library as you.
            </p>
            <div className="mt-5">{newKeyButton}</div>
          </div>
        </div>
      ) : (
        <section
          aria-label="API keys"
          className="overflow-hidden rounded-2xl border border-border bg-card"
        >
          <div
            className={`hidden gap-4 border-b border-border bg-[var(--color-elevated)] px-5 py-2.5 md:grid ${GRID}`}
          >
            {['Name', 'Key', 'Last used', ''].map((h) => (
              <span
                key={h}
                className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground"
              >
                {h}
              </span>
            ))}
          </div>
          {keys.map((k) => (
            <div
              key={k.id}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-t border-border px-5 py-3.5 first:border-t-0 ${GRID}`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[14.5px] font-semibold text-foreground">
                  <Key className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{k.name}</span>
                </div>
                <div className="font-mono text-[12px] text-muted-foreground">
                  Created {formatDate(k.createdAt)}
                </div>
              </div>
              <span className="hidden font-mono text-[12.5px] text-foreground md:block">
                bkr_{k.keyPrefix}…
              </span>
              <span className="hidden font-mono text-[12.5px] text-muted-foreground md:block">
                {k.lastUsedAt === null ? 'Never' : <RelativeTime date={k.lastUsedAt} />}
              </span>
              <div className="flex justify-end">
                <Btn
                  variant="ghost"
                  aria-label={`Revoke key ${k.name}`}
                  onClick={() => setRevoking(k)}
                >
                  Revoke
                </Btn>
              </div>
            </div>
          ))}
        </section>
      )}

      <CreateKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(key) =>
          setKeys((prev) => [
            {
              id: key.id,
              name: key.name,
              keyPrefix: key.keyPrefix,
              createdAt: Date.now(),
              lastUsedAt: null,
            },
            ...(prev ?? []),
          ])
        }
      />

      <Modal
        open={revoking !== null}
        onOpenChange={(o) => {
          if (!o) setRevoking(null);
        }}
        icon={AlertTriangle}
        tone="danger"
        title={revoking !== null ? `Revoke "${revoking.name}"?` : 'Revoke key?'}
        sub="Anything using it stops working right away."
        width={440}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setRevoking(null)}>
              Cancel
            </Btn>
            <DangerButton onClick={() => revoking !== null && void revoke(revoking)}>
              Revoke
            </DangerButton>
          </>
        }
      />
    </>
  );
}

function CreateKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (key: GeneratedKey) => void;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<GeneratedKey | null>(null);

  function close(): void {
    if (pending) return;
    setName('');
    setError(null);
    setGenerated(null);
    onOpenChange(false);
  }

  async function create(): Promise<void> {
    if (!name.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      const r = await apiFetch('/api/auth/me/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? `Could not create the key (${r.status})`);
        return;
      }
      const key = (await r.json()) as GeneratedKey;
      setGenerated(key);
      onCreated(key);
    } catch {
      setError('Could not create the key. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
      icon={KeyRound}
      title={generated !== null ? 'Copy your new key' : 'New API key'}
      sub={
        generated !== null
          ? "It's shown once. After you close this, only the first few characters are kept."
          : undefined
      }
      footer={
        generated !== null ? (
          <Btn variant="primary" onClick={close}>
            Done
          </Btn>
        ) : (
          <>
            <Btn variant="ghost" onClick={close}>
              Cancel
            </Btn>
            <Btn variant="primary" disabled={!name.trim() || pending} onClick={() => void create()}>
              {pending ? 'Creating...' : 'Create key'}
            </Btn>
          </>
        )
      }
    >
      {generated !== null ? (
        <div className="flex min-h-10 items-start gap-2 rounded-lg border border-border bg-[var(--color-sunken)] py-1 pl-3 pr-1">
          <code
            data-testid="api-key-plaintext"
            className="min-w-0 flex-1 select-all break-all py-1.5 font-mono text-[12.5px] leading-relaxed text-foreground"
          >
            {generated.plaintext}
          </code>
          <button
            type="button"
            aria-label="Copy key"
            onClick={() =>
              void navigator.clipboard
                .writeText(generated.plaintext)
                .then(() => toast.success('API key copied'))
            }
            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground"
          >
            <Copy className="size-4" aria-hidden />
          </button>
        </div>
      ) : (
        <label htmlFor="api-key-name" className="block">
          <span className="text-[13.5px] font-medium text-foreground">Name</span>
          <input
            id="api-key-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create();
            }}
            placeholder="e.g. Home scripts"
            maxLength={100}
            className={`${inputCls} mt-1.5`}
          />
          {error !== null && <FieldError>{error}</FieldError>}
        </label>
      )}
    </Modal>
  );
}
