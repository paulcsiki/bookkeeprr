'use client';

import { useState } from 'react';
import { Cpu, DatabaseBackup, Loader2, ScrollText, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Cards,
  NumIn,
  PageHead,
  Row,
  SaveBar,
  SettingsCard,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { toast } from 'sonner';
import type { JobRetention, BackupRetention } from '@/server/db/settings/housekeeping';
import type { VisibilityRetention } from '@/server/db/settings/visibility-retention';
import type { ReleaseRetention } from '@/server/db/settings/release-retention';

export type HousekeepingInitial = {
  jobs: JobRetention;
  backups: BackupRetention;
  visibility: VisibilityRetention;
  releases: ReleaseRetention;
};

type Section = keyof HousekeepingInitial;
const SECTIONS: Section[] = ['jobs', 'backups', 'visibility', 'releases'];

/**
 * Retention policies for the daily housekeeping job. One draft covers all four
 * sections; Save PATCHes each changed section to its own endpoint (so each
 * keeps its own validation and audit row) and re-baselines the ones that saved.
 */
export function HousekeepingForm({ initial }: { initial: HousekeepingInitial }): React.JSX.Element {
  const d = useDraft<HousekeepingInitial>(initial);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);

  // Runs the daily housekeeping job now (backup, pruning) via the admin job trigger.
  async function runNow(): Promise<void> {
    setRunning(true);
    try {
      const r = await apiFetch('/api/jobs/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'housekeeping' }),
      });
      if (!r.ok) {
        toast.error(`Housekeeping failed (${r.status}): ${await r.text()}`);
        return;
      }
      toast.success('Housekeeping started');
    } catch (err) {
      toast.error(`Housekeeping failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunning(false);
    }
  }

  const setField =
    <S extends Section>(section: S, key: keyof HousekeepingInitial[S]) =>
    (n: number): void =>
      d.set((prev) => ({ ...prev, [section]: { ...prev[section], [key]: n } }));

  async function saveSection<S extends Section>(
    section: S,
    body: HousekeepingInitial[S],
  ): Promise<HousekeepingInitial[S] | null> {
    try {
      const r = await apiFetch(`/api/settings/housekeeping/${section}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const text = await r.text();
        toast.error(`Save failed (${r.status}): ${text}`);
        return null;
      }
      const data = (await r.json()) as { config: HousekeepingInitial[S] };
      toast.success(`Saved ${section} retention`);
      return data.config;
    } catch (err) {
      toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  async function save(): Promise<void> {
    setSaving(true);
    try {
      const draft = d.v;
      const changed = SECTIONS.filter(
        (s) => JSON.stringify(draft[s]) !== JSON.stringify(d.base[s]),
      );
      let base = d.base;
      let next = draft;
      let failed = false;
      for (const s of changed) {
        const saved = await saveSection(s, draft[s]);
        if (saved === null) {
          failed = true;
          continue;
        }
        base = { ...base, [s]: saved };
        next = { ...next, [s]: saved };
      }
      d.commit(base);
      // Keep unsaved edits of any section that failed so they can be retried.
      if (failed) d.set(next);
    } finally {
      setSaving(false);
    }
  }

  const { jobs, backups, visibility, releases } = d.v;

  return (
    <>
      <PageHead
        title="Housekeeping"
        desc="What gets cleaned up, and when. The housekeeping job takes a database backup and prunes old rows every day at 03:00; changes apply on the next run."
        actions={
          <Button variant="outline" onClick={() => void runNow()} disabled={running}>
            {running ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
            {running ? 'Running...' : 'Run now'}
          </Button>
        }
      />
      <Cards>
        <SettingsCard
          title="Database backups"
          desc={
            <>
              Daily snapshots in <span className="font-mono">&lt;CONFIG_DIR&gt;/backups</span>.
              Snapshots taken on the 1st of each month are kept separately.
            </>
          }
          icon={DatabaseBackup}
        >
          <Row
            label="Daily backups to keep"
            help="0 turns daily backups off."
            htmlFor="hk-backups-daily"
          >
            <NumIn
              id="hk-backups-daily"
              label="Daily backups to keep"
              value={backups.daily}
              onChange={setField('backups', 'daily')}
              min={0}
              max={365}
              unit="days"
            />
          </Row>
          <Row
            label="Monthly backups to keep"
            help="Taken on the 1st of each month. 0 turns them off."
            htmlFor="hk-backups-monthly"
          >
            <NumIn
              id="hk-backups-monthly"
              label="Monthly backups to keep"
              value={backups.monthlyDay1}
              onChange={setField('backups', 'monthlyDay1')}
              min={0}
              max={365}
              unit="months"
            />
          </Row>
        </SettingsCard>

        <SettingsCard
          title="Background tasks"
          desc="How long to keep finished and failed background task rows."
          icon={Trash2}
        >
          <Row label="Finished tasks" htmlFor="hk-jobs-terminal">
            <NumIn
              id="hk-jobs-terminal"
              label="Finished tasks retention"
              value={jobs.terminalDays}
              onChange={setField('jobs', 'terminalDays')}
              min={1}
              max={3650}
              unit="days"
            />
          </Row>
          <Row
            label="Failed tasks"
            help="Kept longer so you can look into problems."
            htmlFor="hk-jobs-error"
          >
            <NumIn
              id="hk-jobs-error"
              label="Failed tasks retention"
              value={jobs.errorDays}
              onChange={setField('jobs', 'errorDays')}
              min={1}
              max={3650}
              unit="days"
            />
          </Row>
        </SettingsCard>

        <SettingsCard
          title="Audit log and log files"
          desc="Older audit events and rotated log files are deleted on the next run."
          icon={ScrollText}
        >
          <Row label="Audit log" htmlFor="hk-vis-audit">
            <NumIn
              id="hk-vis-audit"
              label="Audit log retention"
              value={visibility.auditRetentionDays}
              onChange={setField('visibility', 'auditRetentionDays')}
              min={1}
              max={3650}
              unit="days"
            />
          </Row>
          <Row label="Log files" htmlFor="hk-vis-logs">
            <NumIn
              id="hk-vis-logs"
              label="Log file retention"
              value={visibility.logRetentionDays}
              onChange={setField('visibility', 'logRetentionDays')}
              min={1}
              max={365}
              unit="days"
            />
          </Row>
        </SettingsCard>

        <SettingsCard
          title="Cached releases"
          desc="Search results bookkeeprr remembers. Releases linked to a download are always kept."
          icon={Cpu}
        >
          <Row
            label="Always keep the best"
            help="Highest-scored releases per series, whatever their age."
            htmlFor="hk-rel-keep"
          >
            <NumIn
              id="hk-rel-keep"
              label="Best releases to keep per series"
              value={releases.keepPerSeries}
              onChange={setField('releases', 'keepPerSeries')}
              min={0}
              max={10000}
              unit="per series"
            />
          </Row>
          <Row label="Forget the rest after" htmlFor="hk-rel-age">
            <NumIn
              id="hk-rel-age"
              label="Release age limit"
              value={releases.olderThanDays}
              onChange={setField('releases', 'olderThanDays')}
              min={1}
              max={3650}
              unit="days"
            />
          </Row>
        </SettingsCard>
      </Cards>
      <SaveBar dirty={d.dirty} onDiscard={d.reset} onSave={() => void save()} saving={saving} />
    </>
  );
}
