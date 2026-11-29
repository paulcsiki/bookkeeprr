'use client';

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Terminal } from 'lucide-react';
import { Skeleton, cn } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-fetch';
import { useCopyFeedback } from '@/lib/use-copy-feedback';
import {
  CodeBlock,
  CopyFailed,
  FIELD_LABEL,
  LinkButton,
  Notice,
  PANEL,
  Segmented,
} from '@/components/agents/AgentPrimitives';

type SetupStep = { kind: 'command' | 'config' | 'text'; text: string; language?: string };
type ClientSetup = { id: string; name: string; steps: SetupStep[]; headless?: SetupStep[] };
type SetupInfo = { mcpUrl: string; clients: ClientSetup[] };

export const SETUP_INFO_KEY = ['mcp', 'setup-info'] as const;

type Mode = 'browser' | 'headless';

/** "Connect an agent": the MCP URL plus per-client setup steps. */
export function ConnectAgentPanel({
  onCreateToken,
}: {
  onCreateToken: () => void;
}): React.JSX.Element {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: SETUP_INFO_KEY,
    queryFn: async (): Promise<SetupInfo> => {
      const r = await apiFetch('/api/mcp/setup-info');
      if (!r.ok) throw new Error('Failed to load setup info');
      return (await r.json()) as SetupInfo;
    },
  });

  return (
    <section className={PANEL} aria-labelledby="connect-agent-title">
      <div>
        <h3 id="connect-agent-title" className="m-0 font-display text-base font-semibold">
          Connect an agent
        </h3>
        <p className="mb-0 mt-1 text-[0.8125rem] text-muted-foreground">
          Add this server to your agent, then approve it in the browser window it opens.
        </p>
      </div>
      {isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
          <Skeleton variant="line" width="30%" />
          <Skeleton variant="line" width="100%" height={36} />
          <Skeleton variant="line" width="70%" height={32} />
          <Skeleton variant="line" width="100%" height={44} />
          <Skeleton variant="line" width="100%" height={44} />
        </div>
      ) : isError || !data ? (
        <Notice tone="danger" role="alert">
          Could not load setup instructions.{' '}
          <LinkButton onClick={() => void refetch()}>Retry</LinkButton>
        </Notice>
      ) : (
        <SetupBody info={data} onCreateToken={onCreateToken} />
      )}
    </section>
  );
}

function SetupBody({
  info,
  onCreateToken,
}: {
  info: SetupInfo;
  onCreateToken: () => void;
}): React.JSX.Element {
  const { copied, failed, copy } = useCopyFeedback();
  const [clientId, setClientId] = useState(info.clients[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>('browser');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const index = Math.max(
    0,
    info.clients.findIndex((c) => c.id === clientId),
  );
  const current = info.clients[index];
  const headless = mode === 'headless' && current?.headless !== undefined;
  const steps = (headless ? current?.headless : current?.steps) ?? [];

  function select(i: number, focus: boolean): void {
    const c = info.clients[i];
    if (!c) return;
    setClientId(c.id);
    if (!c.headless) setMode('browser');
    if (focus) tabRefs.current[i]?.focus();
  }

  function onTabKey(e: React.KeyboardEvent, i: number): void {
    const n = info.clients.length;
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % n
        : e.key === 'ArrowLeft'
          ? (i - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    select(next, true);
  }

  return (
    <>
      <div>
        <label className={FIELD_LABEL} htmlFor="mcp-url">
          MCP server URL
        </label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input
            id="mcp-url"
            readOnly
            value={info.mcpUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="font-mono text-[0.82rem]"
          />
          <Button type="button" variant="outline" onClick={() => copy('url', info.mcpUrl)}>
            {copied === 'url' ? <Check className="text-ok" /> : <Copy />}
            {copied === 'url' ? 'Copied' : 'Copy'}
          </Button>
        </div>
        {failed === 'url' && <CopyFailed />}
      </div>

      <div
        role="tablist"
        aria-label="Agent"
        className="flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none]"
      >
        {info.clients.map((c, i) => {
          const selected = i === index;
          return (
            <button
              key={c.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`agent-tab-${c.id}`}
              aria-selected={selected}
              aria-controls="agent-tabpanel"
              tabIndex={selected ? 0 : -1}
              onClick={() => select(i, false)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {c.name}
            </button>
          );
        })}
      </div>

      {current && (
        <div
          id="agent-tabpanel"
          role="tabpanel"
          aria-labelledby={`agent-tab-${current.id}`}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Segmented<Mode>
              label="Setup mode"
              value={headless ? 'headless' : 'browser'}
              onChange={setMode}
              className="w-fit [&_button]:h-8 [&_button]:text-[0.8125rem]"
              options={[
                { value: 'browser', label: 'Sign in with browser' },
                {
                  value: 'headless',
                  label: (
                    <>
                      <Terminal size={13} aria-hidden /> Headless token
                    </>
                  ),
                  disabled: !current.headless,
                  describedBy: current.headless ? undefined : 'headless-unavailable-note',
                },
              ]}
            />
            {!current.headless && (
              <span id="headless-unavailable-note" className="text-[0.78rem] text-muted-foreground">
                {current.name} always signs in through the browser.
              </span>
            )}
          </div>

          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {steps.map((s, i) => {
              const key = `${current.id}-${headless ? 'h' : 'b'}-${i}`;
              return (
                <li key={key} className="grid grid-cols-[1.6rem_minmax(0,1fr)] items-start gap-3">
                  <span
                    aria-hidden
                    className="grid size-[1.6rem] place-items-center rounded-full border border-border bg-secondary font-mono text-[0.72rem] text-muted-foreground"
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    {s.kind === 'text' ? (
                      <p className="m-0 pt-0.5 text-sm leading-normal">{s.text}</p>
                    ) : (
                      <CodeBlock
                        text={s.text}
                        prompt={s.kind === 'command'}
                        done={copied === key}
                        failed={failed === key}
                        copyLabel={s.kind === 'command' ? 'Copy command' : 'Copy config'}
                        onCopy={() => copy(key, s.text)}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {headless && (
            <Notice tone="info" role="note" icon={<KeyRound size={15} />}>
              Replace <span className="font-mono text-foreground">&lt;token&gt;</span> with a token
              from <LinkButton onClick={onCreateToken}>Create a token</LinkButton>. Tokens expire
              with the duration you pick and can&apos;t be refreshed.
            </Notice>
          )}
        </div>
      )}
    </>
  );
}
