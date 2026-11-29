'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { History, Loader2, Repeat2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CardBody, Row, SegEnd, SettingsCard, ToggleEnd } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';

type RunRow = {
  id: number;
  status: 'running' | 'completed' | 'failed';
  windowDays: number | null;
  triggeredAt: string;
  completedAt: string | null;
  releasesTotal: number;
  releasesFlipped: number;
  releasesRescored: number;
};

type Window = '30' | '90' | '180' | 'all';

const WINDOW_TO_VALUE: Record<Window, number | null> = {
  '30': 30,
  '90': 90,
  '180': 180,
  all: null,
};

/**
 * "Replay matcher" card. The window choice and Run replay are actions, not
 * saved settings; the auto-replay toggle saves as soon as it flips.
 */
export function ReplayCard({
  initialAutoReplay,
}: {
  initialAutoReplay: boolean;
}): React.JSX.Element {
  const [windowSel, setWindowSel] = useState<Window>('90');
  const [busy, setBusy] = useState(false);
  const [lastRun, setLastRun] = useState<RunRow | null>(null);
  const [autoReplay, setAutoReplay] = useState<boolean>(initialAutoReplay);
  const [autoReplayBusy, setAutoReplayBusy] = useState(false);

  async function toggleAutoReplay(next: boolean): Promise<void> {
    setAutoReplayBusy(true);
    try {
      const r = await apiFetch('/api/settings/matcher/auto-replay', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      if (!r.ok) {
        toast.error(`Failed to ${next ? 'enable' : 'disable'} auto-replay`);
        return;
      }
      setAutoReplay(next);
      toast.success(next ? 'Auto-replay enabled' : 'Auto-replay disabled');
    } finally {
      setAutoReplayBusy(false);
    }
  }

  async function loadLast(): Promise<void> {
    try {
      const r = await apiFetch('/api/settings/matcher/replays?limit=1');
      if (!r.ok) return;
      const body = (await r.json()) as { runs: RunRow[] };
      setLastRun(body.runs[0] ?? null);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadLast();
  }, []);

  useEffect(() => {
    if (lastRun?.status !== 'running') return;
    const t = setInterval(() => void loadLast(), 5000);
    return () => clearInterval(t);
  }, [lastRun?.status]);

  async function runReplay(): Promise<void> {
    setBusy(true);
    try {
      const r = await apiFetch('/api/settings/matcher/replays', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ windowDays: WINDOW_TO_VALUE[windowSel] }),
      });
      if (r.status === 409) {
        const body = (await r.json()) as { runId: number };
        toast.error(`A replay is already running (run #${body.runId})`);
      } else if (!r.ok) {
        const text = await r.text();
        toast.error(`Replay failed to start: ${text}`);
      } else {
        toast.success('Replay enqueued');
        await loadLast();
      }
    } finally {
      setBusy(false);
    }
  }

  const isRunning = lastRun?.status === 'running';

  return (
    <SettingsCard
      title="Replay matcher"
      desc="Re-score past releases with your current settings, review the decisions that would change and grab the ones you want."
      icon={Repeat2}
      right={
        <Button asChild size="sm" variant="ghost">
          <Link href="/settings/matcher/replays">
            <History aria-hidden /> History
          </Link>
        </Button>
      }
    >
      <Row label="Look back">
        <SegEnd<Window>
          label="Replay window"
          value={windowSel}
          onChange={setWindowSel}
          options={[
            { v: '30', l: '30 days' },
            { v: '90', l: '90 days' },
            { v: '180', l: '180 days' },
            { v: 'all', l: 'All retained' },
          ]}
        />
      </Row>
      <Row
        label="Replay after saving"
        htmlFor="auto-replay-toggle"
        help="Runs a 90-day replay automatically whenever the scoring weights or the adult filter change. Saves immediately."
      >
        <ToggleEnd
          id="auto-replay-toggle"
          label="Replay after saving"
          on={autoReplay}
          disabled={autoReplayBusy}
          onChange={(v) => void toggleAutoReplay(v)}
        />
      </Row>
      <CardBody className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          onClick={() => void runReplay()}
          disabled={busy || isRunning}
        >
          {busy || isRunning ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <Repeat2 aria-hidden />
          )}
          {isRunning ? 'Replay running...' : 'Run replay'}
        </Button>
        {lastRun ? (
          <Link
            href={`/settings/matcher/replays/${lastRun.id}`}
            className="ml-auto text-[13px] text-muted-foreground hover:text-foreground"
          >
            Last run {new Date(lastRun.triggeredAt).toLocaleString()} ·{' '}
            <span className="font-mono">{lastRun.releasesFlipped}</span> flipped ·{' '}
            <span className="font-mono">{lastRun.releasesRescored}</span> rescored ·{' '}
            <span className="text-primary">view results</span>
          </Link>
        ) : (
          <span className="ml-auto text-[13px] text-muted-foreground">No replays yet</span>
        )}
      </CardBody>
    </SettingsCard>
  );
}
