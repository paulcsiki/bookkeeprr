'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Repeat2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { VirtualList } from '@/components/ui/virtual-list';
import { CardBody, Row as SettingRow, SettingsCard, StatusPill } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { toast } from 'sonner';
import { replayStatusTone } from '../status';

function formatJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

type Run = {
  id: number;
  status: 'running' | 'completed' | 'failed';
  windowDays: number | null;
  triggeredAt: string;
  completedAt: string | null;
  releasesTotal: number;
  releasesFlipped: number;
  releasesRescored: number;
  errorMessage: string | null;
  weightsSnapshotJson: string;
  adultFilterSnapshotJson: string;
  seriesId: number | null;
  seriesTitle: string | null;
};

type Row = {
  id: number;
  releaseId: number;
  oldScore: number | null;
  newScore: number | null;
  oldWouldGrab: boolean;
  newWouldGrab: boolean;
  changedKind: 'flipped' | 'rescored';
  adoptedAt: string | null;
  release: {
    id: number;
    title: string;
    seriesId: number | null;
    seriesTitle: string | null;
  } | null;
};

export function ReplayDetail({
  runId,
  initialRun,
}: {
  runId: number;
  initialRun: Run;
}): React.JSX.Element {
  const [tab, setTab] = useState<'flipped' | 'rescored'>('flipped');
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adopting, setAdopting] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load(kind: 'flipped' | 'rescored'): Promise<void> {
    setRows([]);
    setSelected(new Set());
    setLoading(true);
    try {
      const r = await apiFetch(
        `/api/settings/matcher/replays/${runId}?kind=${kind}&page=0&pageSize=200`,
      );
      if (!r.ok) {
        toast.error(`Load failed: ${r.status}`);
        return;
      }
      const body = (await r.json()) as { rows: Row[] };
      setRows(body.rows);
      setSelected(new Set());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(tab);
  }, [tab, runId]);

  function toggle(id: number): void {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function adopt(): Promise<void> {
    if (selected.size === 0) return;
    setAdopting(true);
    try {
      const r = await apiFetch(`/api/settings/matcher/replays/${runId}/adopt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ replayIds: Array.from(selected) }),
      });
      if (!r.ok) {
        toast.error(`Adopt failed: ${await r.text()}`);
        return;
      }
      const body = (await r.json()) as { adopted: number; failed: Array<{ error: string }> };
      if (body.failed.length === 0) {
        toast.success(`Adopted ${body.adopted} decision${body.adopted === 1 ? '' : 's'}`);
      } else {
        toast.warning(`Adopted ${body.adopted}, ${body.failed.length} failed`);
      }
      await load(tab);
    } finally {
      setAdopting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <SettingsCard
        title="Run summary"
        icon={Repeat2}
        right={
          <StatusPill tone={replayStatusTone(initialRun.status)}>{initialRun.status}</StatusPill>
        }
      >
        <SettingRow label="Window">
          <div className="text-[13.5px] md:text-right">
            {initialRun.windowDays === null ? 'All retained' : `Last ${initialRun.windowDays} days`}{' '}
            · <span className="font-mono">{initialRun.releasesTotal}</span> evaluated
          </div>
        </SettingRow>
        <SettingRow label="Triggered">
          <div className="font-mono text-[13px] md:text-right">
            {new Date(initialRun.triggeredAt).toLocaleString()}
          </div>
        </SettingRow>
        {initialRun.completedAt ? (
          <SettingRow label="Completed">
            <div className="font-mono text-[13px] md:text-right">
              {new Date(initialRun.completedAt).toLocaleString()}
            </div>
          </SettingRow>
        ) : null}
        {initialRun.seriesId !== null ? (
          <SettingRow label="Scope">
            <div className="text-[13.5px] md:text-right">
              <Link
                href={`/library/${initialRun.seriesId}`}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {initialRun.seriesTitle ?? `Series #${initialRun.seriesId}`}
              </Link>
            </div>
          </SettingRow>
        ) : null}
        {initialRun.errorMessage ? (
          <CardBody className="text-[13px] text-err">Error: {initialRun.errorMessage}</CardBody>
        ) : null}
        <CardBody>
          <details className="text-[13px] text-muted-foreground">
            <summary className="cursor-pointer hover:text-foreground">
              Snapshot weights and filter
            </summary>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div>
                <div className="mb-1 text-[12px]">Weights</div>
                <pre className="whitespace-pre-wrap break-all rounded-lg border border-border bg-sunken p-3 font-mono text-[12px] text-foreground">
                  {formatJson(initialRun.weightsSnapshotJson)}
                </pre>
              </div>
              <div>
                <div className="mb-1 text-[12px]">Adult filter</div>
                <pre className="whitespace-pre-wrap break-all rounded-lg border border-border bg-sunken p-3 font-mono text-[12px] text-foreground">
                  {formatJson(initialRun.adultFilterSnapshotJson)}
                </pre>
              </div>
            </div>
          </details>
        </CardBody>
      </SettingsCard>

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'flipped' | 'rescored')}>
        <TabsList>
          <TabsTrigger value="flipped">Flipped ({initialRun.releasesFlipped})</TabsTrigger>
          <TabsTrigger value="rescored">Rescored ({initialRun.releasesRescored})</TabsTrigger>
        </TabsList>

        <TabsContent value="flipped" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[13px] text-muted-foreground">
              <span className="font-mono">{selected.size}</span> selected of{' '}
              <span className="font-mono">{rows.length}</span>
            </div>
            <Button size="sm" onClick={adopt} disabled={selected.size === 0 || adopting}>
              Grab {selected.size > 0 ? selected.size : ''} selected
            </Button>
          </div>
          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <VirtualList
              items={rows}
              estimateSize={() => 56}
              keyExtractor={(r) => r.id}
              className="max-h-[60vh]"
              renderItem={(r) => (
                <RowItem row={r} selected={selected.has(r.id)} onToggle={() => toggle(r.id)} />
              )}
            />
            {!loading && rows.length === 0 && (
              <CardBody className="text-[13px] text-muted-foreground">
                No flipped decisions.
              </CardBody>
            )}
          </div>
        </TabsContent>

        <TabsContent value="rescored">
          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <VirtualList
              items={rows}
              estimateSize={() => 56}
              keyExtractor={(r) => r.id}
              className="max-h-[60vh]"
              renderItem={(r) => <RowItem row={r} selected={false} onToggle={null} />}
            />
            {!loading && rows.length === 0 && (
              <CardBody className="text-[13px] text-muted-foreground">
                No rescored decisions.
              </CardBody>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function RowItem({
  row,
  selected,
  onToggle,
}: {
  row: Row;
  selected: boolean;
  onToggle: (() => void) | null;
}): React.JSX.Element {
  const adoptable =
    row.changedKind === 'flipped' && row.newWouldGrab && !row.oldWouldGrab && !row.adoptedAt;
  return (
    <div className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3 border-b border-border px-5 py-2.5 last:border-0">
      <div>
        {onToggle && adoptable ? (
          <Checkbox
            checked={selected}
            onCheckedChange={onToggle}
            aria-label={`Select ${row.release?.title ?? `release #${row.releaseId}`}`}
          />
        ) : (
          <div className="w-4" />
        )}
      </div>
      <div className="min-w-0">
        <div className="truncate font-mono text-[12.5px] text-foreground">
          {row.release?.title ?? `release #${row.releaseId}`}
        </div>
        <div className="truncate text-[12px] text-muted-foreground">
          {row.release?.seriesTitle ?? '-'}
        </div>
      </div>
      <div className="font-mono text-[12px] text-muted-foreground">
        {row.oldScore ?? '-'} → {row.newScore ?? '-'}
      </div>
      <div>
        {row.adoptedAt ? (
          <StatusPill tone="ok">adopted</StatusPill>
        ) : row.changedKind === 'flipped' ? (
          <StatusPill tone={row.newWouldGrab ? 'primary' : 'muted'}>
            {row.newWouldGrab ? 'now grabs' : 'no longer grabs'}
          </StatusPill>
        ) : (
          <span className="text-[12px] text-muted-foreground">rescored</span>
        )}
      </div>
    </div>
  );
}
