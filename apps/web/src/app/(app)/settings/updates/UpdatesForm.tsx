'use client';

import { useState } from 'react';
import {
  ArrowUpRight,
  Box,
  CalendarClock,
  Check,
  CircleCheck,
  CircleHelp,
  History,
  Loader2,
  RefreshCw,
  Rocket,
  Tags,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RelativeTime } from '@/components/RelativeTime';
import { VersionHistoryDialog } from '@/components/VersionHistoryDialog';
import {
  Cards,
  PageHead,
  Row,
  SegEnd,
  SettingsCard,
  StatusPill,
  ToggleEnd,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage, readJson } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${String(d)}d ${String(h)}h ${String(m)}m`;
  if (h > 0) return `${String(h)}h ${String(m)}m`;
  return `${String(m)}m`;
}

type Mode = 'auto' | 'docker' | 'kubernetes' | 'unknown';

type Frequency = 'hourly' | 'daily' | 'weekly' | 'off';
type Behavior = 'notify' | 'auto-download' | 'auto-install';

type Props = {
  initial: {
    config: {
      frequency: Frequency;
      behavior: Behavior;
      notifyOnIntegrations: boolean;
      showChangelogOnFirstLaunch: boolean;
    };
    state: {
      latestVersion: string | null;
      latestReleaseUrl: string | null;
      fetchedAt: string | null;
      fetchError: string | null;
    };
    override: { mode: Mode };
    detected: 'docker' | 'kubernetes' | 'standalone';
    effectiveMode: 'docker' | 'kubernetes' | 'standalone';
    buildInfo: {
      version: string;
      commit: string;
      builtAt: string;
      channel: string;
      runtime: string;
      uptime: number;
    };
  };
};

const FREQUENCY_OPTIONS: { v: Frequency; l: string }[] = [
  { v: 'off', l: 'Off' },
  { v: 'hourly', l: 'Hourly' },
  { v: 'daily', l: 'Daily' },
  { v: 'weekly', l: 'Weekly' },
];

const BEHAVIOR_OPTIONS: { v: Behavior; l: string }[] = [
  { v: 'notify', l: 'Notify' },
  { v: 'auto-download', l: 'Auto-download' },
  { v: 'auto-install', l: 'Auto-install' },
];

const MODE_OPTIONS: { v: 'auto' | 'docker' | 'kubernetes'; l: string }[] = [
  { v: 'auto', l: 'Detect' },
  { v: 'docker', l: 'Docker' },
  { v: 'kubernetes', l: 'Kubernetes' },
];

const CHANNELS: { name: string; desc: string; current: boolean }[] = [
  { name: 'Stable', desc: 'Tagged releases on GitHub. Recommended.', current: true },
  { name: 'Beta', desc: 'Release candidates. Help test before stable cuts.', current: false },
  { name: 'Nightly', desc: 'Builds from main. Things will break.', current: false },
];

type UpdateStatus = 'checking' | 'current' | 'update' | 'error' | 'unknown';

export function UpdatesForm({ initial }: Props): React.JSX.Element {
  const [config, setConfig] = useState(initial.config);
  const [override, setOverride] = useState(initial.override);
  const [state, setState] = useState(initial.state);
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  async function patchConfig(next: Partial<typeof config>): Promise<void> {
    const merged = { ...config, ...next };
    setConfig(merged);
    const r = await apiFetch('/api/settings/updates', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (!r.ok) {
      toast.error('Save failed');
      setConfig(config);
    }
  }

  async function setMode(mode: Mode): Promise<void> {
    setOverride({ mode });
    const r = await apiFetch('/api/settings/deployment-mode', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (!r.ok) {
      toast.error('Save failed');
    } else {
      toast.success('Deployment mode updated');
    }
  }

  async function checkNow(): Promise<void> {
    setBusy(true);
    try {
      const r = await apiFetch('/api/updates/check', { method: 'POST' });
      if (r.status === 429) {
        const body = await readJson<{ retryAfterSeconds?: number }>(r);
        toast.warning(
          typeof body?.retryAfterSeconds === 'number'
            ? `Already checked recently, try again in ${body.retryAfterSeconds}s`
            : 'Already checked recently, try again shortly',
        );
        return;
      }
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Check failed'));
        return;
      }
      const body = await readJson<{ state?: typeof initial.state }>(r);
      if (body?.state === undefined) {
        toast.error(`Check failed (HTTP ${r.status})`);
        return;
      }
      setState(body.state);
      toast.success('Update check complete');
    } finally {
      setBusy(false);
    }
  }

  const updateAvailable =
    state.latestVersion !== null && state.latestVersion !== `v${initial.buildInfo.version}`;

  const status: UpdateStatus = busy
    ? 'checking'
    : state.fetchError
      ? 'error'
      : updateAvailable
        ? 'update'
        : state.latestVersion !== null
          ? 'current'
          : 'unknown';

  const heroTitle: Record<UpdateStatus, string> = {
    checking: 'Checking GitHub...',
    update: `${state.latestVersion ?? ''} is available`,
    error: "Couldn't check for updates",
    current: "You're up to date",
    unknown: 'Not checked yet',
  };
  const HeroIcon =
    status === 'checking'
      ? Loader2
      : status === 'update'
        ? Rocket
        : status === 'error'
          ? X
          : status === 'current'
            ? CircleCheck
            : CircleHelp;
  const heroTone =
    status === 'update'
      ? 'bg-primary text-primary-foreground'
      : status === 'error'
        ? 'bg-err text-background'
        : status === 'current'
          ? 'bg-ok text-background'
          : 'bg-elevated-2 text-muted-foreground';

  const runningLine = (
    <>
      Running v{initial.buildInfo.version} ({initial.buildInfo.commit})
      {state.fetchedAt ? (
        <>
          {' · last checked '}
          <RelativeTime date={state.fetchedAt} />
        </>
      ) : (
        ' · no successful check yet'
      )}
    </>
  );

  const buildFacts: [string, string][] = [
    ['Version', `v${initial.buildInfo.version}`],
    ['Commit', initial.buildInfo.commit],
    ['Built', initial.buildInfo.builtAt],
    ['Runtime', initial.buildInfo.runtime],
    ['Channel', initial.buildInfo.channel],
    ['Uptime', formatUptime(initial.buildInfo.uptime)],
  ];

  return (
    <>
      <PageHead
        title="Updates"
        desc="bookkeeprr checks GitHub for new releases. It never installs itself; when an update is out you get the right command for how you run it."
        actions={
          <>
            <Button variant="outline" onClick={() => setHistoryOpen(true)}>
              <History aria-hidden /> Release notes
            </Button>
            <Button variant="outline" onClick={() => void checkNow()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
              Check now
            </Button>
          </>
        }
      />
      <Cards>
        <section
          aria-label="Update status"
          className={cn(
            'overflow-hidden rounded-2xl border bg-card',
            status === 'update' ? 'border-primary' : 'border-border',
          )}
        >
          <div className="flex flex-wrap items-center gap-4 p-5">
            <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', heroTone)}>
              <HeroIcon
                className={cn('size-6', status === 'checking' && 'animate-spin')}
                aria-hidden
              />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-display text-[22px] font-semibold">{heroTitle[status]}</div>
              <div className="mt-0.5 break-words font-mono text-[12.5px] text-muted-foreground">
                {status === 'error' ? state.fetchError : runningLine}
              </div>
            </div>
            {status === 'update' && state.latestReleaseUrl ? (
              <a
                href={state.latestReleaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 text-[13px] font-medium hover:bg-hover"
              >
                Read on GitHub <ArrowUpRight className="size-3.5" aria-hidden />
              </a>
            ) : null}
          </div>
          {status === 'update' ? (
            <div className="border-t border-border bg-elevated p-5">
              <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                How to install · {initial.effectiveMode}
              </div>
              {initial.effectiveMode === 'docker' ? (
                <pre className="overflow-x-auto rounded-xl border border-border bg-sunken p-4 font-mono text-[12.5px] leading-relaxed text-foreground">
                  <code>docker compose pull &amp;&amp; docker compose up -d</code>
                </pre>
              ) : initial.effectiveMode === 'kubernetes' ? (
                <p className="text-[13px] text-muted-foreground">
                  Update via your orchestrator (Helm, ArgoCD, kubectl set image, etc.). bookkeeprr
                  does not self-install in Kubernetes.
                </p>
              ) : (
                <p className="text-[13px] text-muted-foreground">
                  Update method depends on how you deployed bookkeeprr. Pull the new image and
                  restart your container.
                </p>
              )}
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => setHistoryOpen(true)}
              >
                View changelog
              </Button>
            </div>
          ) : null}
        </section>

        <SettingsCard
          title="Release channel"
          desc="Only stable releases are published today."
          icon={Tags}
        >
          <div className="grid gap-3 p-5 md:grid-cols-3">
            {CHANNELS.map((c) => (
              <div
                key={c.name}
                aria-disabled={!c.current || undefined}
                className={cn(
                  'rounded-xl border p-4',
                  c.current ? 'border-primary bg-elevated' : 'border-border opacity-50',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14.5px] font-semibold">{c.name}</span>
                  {c.current ? (
                    <StatusPill tone="primary" icon={Check}>
                      Current
                    </StatusPill>
                  ) : (
                    <StatusPill tone="muted">Coming soon</StatusPill>
                  )}
                </div>
                <p className="mt-1 text-[13px] text-muted-foreground">{c.desc}</p>
              </div>
            ))}
          </div>
        </SettingsCard>

        <SettingsCard
          title="Checking and notices"
          desc="Changes save as you make them."
          icon={CalendarClock}
        >
          <Row label="Check for updates" help="How often to ask GitHub for new releases.">
            <SegEnd
              label="Check frequency"
              value={config.frequency}
              onChange={(v) => void patchConfig({ frequency: v })}
              options={FREQUENCY_OPTIONS}
            />
          </Row>
          <Row
            label="When an update is ready"
            help={
              config.behavior !== 'notify'
                ? `Auto-${config.behavior === 'auto-download' ? 'download' : 'install'} is not yet supported on this deployment and falls back to notify.`
                : 'What to do when a newer release is detected. Installing is always up to you.'
            }
          >
            <SegEnd
              label="When an update is ready"
              value={config.behavior}
              onChange={(v) => void patchConfig({ behavior: v })}
              options={BEHAVIOR_OPTIONS}
            />
          </Row>
          <Row
            label={`Show "What's new" after updating`}
            help="Opens the release notes once, the first time someone visits after an update."
          >
            <ToggleEnd
              label="Show what's new after updating"
              on={config.showChangelogOnFirstLaunch}
              onChange={(v) => void patchConfig({ showChangelogOnFirstLaunch: v })}
            />
          </Row>
          <Row
            label="Announce updates on Discord and Apprise"
            help="Uses the channels set up under Notifications."
          >
            <ToggleEnd
              label="Announce updates on integrations"
              on={config.notifyOnIntegrations}
              onChange={(v) => void patchConfig({ notifyOnIntegrations: v })}
            />
          </Row>
        </SettingsCard>

        <SettingsCard
          title="How bookkeeprr is running"
          desc="Decides which update instructions you see."
          icon={Box}
        >
          <Row
            label="Deployment"
            help={
              <>
                Detected <span className="font-mono text-foreground">{initial.detected}</span> via{' '}
                <span className="font-mono">/.dockerenv</span> and{' '}
                <span className="font-mono">KUBERNETES_SERVICE_HOST</span>; effective mode{' '}
                <span className="font-mono text-foreground">{initial.effectiveMode}</span>.{' '}
                {initial.detected === 'standalone'
                  ? "It reads as standalone because bookkeeprr isn't running inside a recognized container orchestrator (e.g. local/dev or bare-metal). Force a mode to get the matching install instructions."
                  : 'Override only if detection is wrong.'}
              </>
            }
          >
            <SegEnd
              label="Deployment mode"
              value={override.mode === 'unknown' ? 'auto' : override.mode}
              onChange={(v) => void setMode(v)}
              options={MODE_OPTIONS}
            />
          </Row>
          <div className="grid grid-cols-2 gap-x-8 gap-y-3 px-5 py-4 sm:grid-cols-3 lg:grid-cols-6">
            {buildFacts.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
                  {k}
                </div>
                <div className="mt-1 truncate font-mono text-[13.5px] text-foreground" title={v}>
                  {v}
                </div>
              </div>
            ))}
          </div>
        </SettingsCard>
      </Cards>

      <VersionHistoryDialog open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}
