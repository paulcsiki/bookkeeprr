'use client';

import { useEffect, useState } from 'react';
import {
  CircleCheck,
  Copy,
  Eye,
  EyeOff,
  Key,
  KeyRound,
  RefreshCw,
  Terminal,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { Button, buttonVariants } from '@/components/ui/button';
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
import { CardBody, Cards, Row, SettingsCard, StatusPill } from '@/components/settings/ui';

type State = { enabled: boolean; key: string; createdAt: string | null };

const MASKED = '•'.repeat(43);

/** API key card (status, reveal, test, regenerate, turn off) + a "Try it" example. */
export function ApiKeyCard(): React.JSX.Element {
  const [state, setState] = useState<State | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [pending, setPending] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [confirm, setConfirm] = useState<null | 'regen' | 'off'>(null);
  // Example URL uses the address this page was opened on; set after mount.
  const [origin, setOrigin] = useState('http://localhost:3000');
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  async function refresh(): Promise<void> {
    try {
      const r = await apiFetch('/api/settings/api-key');
      if (r.status === 403) {
        setForbidden(true);
        return;
      }
      if (!r.ok) {
        toast.error(`Failed to load settings (${r.status})`);
        return;
      }
      setState((await r.json()) as State);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => {
    void refresh();
  }, []);

  async function generate(): Promise<void> {
    setPending(true);
    try {
      const r = await apiFetch('/api/settings/api-key', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'generate' }),
      });
      if (!r.ok) throw new Error(`generate failed (${r.status})`);
      const next = (await r.json()) as State;
      setState(next);
      setRevealed(true);
      toast.success('API key generated. Reload the page so the bundled UI picks it up.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }

  async function disable(): Promise<void> {
    setPending(true);
    try {
      const r = await apiFetch('/api/settings/api-key', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'disable' }),
      });
      if (!r.ok) throw new Error(`disable failed (${r.status})`);
      const next = (await r.json()) as State;
      setState(next);
      setRevealed(false);
      toast.success('API auth disabled.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }

  async function testKey(): Promise<void> {
    setPending(true);
    try {
      const r = await apiFetch('/api/settings/api-key/test', { method: 'POST' });
      const body = await r.json();
      if (r.ok && body.ok) toast.success('OK. The current request was authenticated.');
      else toast.error(`Failed (${r.status}) ${body.error ?? ''}`);
    } finally {
      setPending(false);
    }
  }

  if (forbidden) {
    return (
      <div className="text-sm text-muted-foreground">
        API access requires an administrator account.
      </div>
    );
  }
  if (state === null) return <div className="text-sm text-muted-foreground">Loading...</div>;

  return (
    <Cards>
      <SettingsCard
        title="API key"
        desc="Authenticates the Readarr-compatible API and any script that talks to bookkeeprr."
        icon={Key}
        right={
          state.enabled ? (
            <StatusPill tone="ok" icon={CircleCheck}>
              Active
            </StatusPill>
          ) : (
            <StatusPill tone="muted">Off</StatusPill>
          )
        }
      >
        {!state.enabled ? (
          <div className="flex flex-wrap items-center gap-4 px-5 py-5">
            <p className="min-w-0 flex-1 text-[13.5px] text-muted-foreground">
              No key yet. Until you generate one, the API only accepts signed-in requests.
            </p>
            <Button onClick={() => void generate()} disabled={pending}>
              <KeyRound aria-hidden /> Generate key
            </Button>
          </div>
        ) : (
          <>
            <Row
              label="Key"
              help={
                state.createdAt ? (
                  <>
                    Created <RelativeTime date={state.createdAt} />
                  </>
                ) : undefined
              }
            >
              <div className="flex h-10 items-center gap-1 rounded-lg border border-border bg-sunken pl-3 pr-1">
                <code
                  data-testid="api-key-value"
                  className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground"
                >
                  {revealed ? state.key : MASKED}
                </code>
                <button
                  type="button"
                  onClick={() => setRevealed((r) => !r)}
                  aria-label={revealed ? 'Hide key' : 'Reveal key'}
                  className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
                >
                  {revealed ? (
                    <EyeOff className="size-4" aria-hidden />
                  ) : (
                    <Eye className="size-4" aria-hidden />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(state.key)
                      .then(() => toast.success('API key copied'))
                      .catch(() => toast.error('Could not copy the key'));
                  }}
                  aria-label="Copy key"
                  className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
                >
                  <Copy className="size-4" aria-hidden />
                </button>
              </div>
            </Row>
            <CardBody className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void testKey()} disabled={pending}>
                <Zap aria-hidden /> Test
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirm('regen')}
                disabled={pending}
              >
                <RefreshCw aria-hidden /> Regenerate
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirm('off')}
                disabled={pending}
              >
                Turn off
              </Button>
            </CardBody>
          </>
        )}
      </SettingsCard>

      <SettingsCard title="Try it" icon={Terminal}>
        <pre className="overflow-x-auto px-5 py-4 font-mono text-[12.5px] leading-relaxed text-foreground">
          <code>{`curl -H "X-Api-Key: $BOOKKEEPRR_KEY" \\\n  ${origin}/api/readarr/v1/system/status`}</code>
        </pre>
        <div className="px-5 py-3 text-[12.5px] text-muted-foreground">
          <span className="font-mono text-foreground">/api/health</span> and{' '}
          <span className="font-mono text-foreground">/api/first-run/*</span> never need a key.
        </div>
      </SettingsCard>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'regen' ? 'Regenerate the API key?' : 'Turn off the API key?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'regen'
                ? 'The current key stops working immediately. Update every app that uses it.'
                : 'Apps using the key lose access until you generate a new one.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => {
                const action = confirm;
                setConfirm(null);
                if (action === 'regen') void generate();
                else if (action === 'off') void disable();
              }}
            >
              {confirm === 'regen' ? 'Regenerate' : 'Turn off'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Cards>
  );
}
