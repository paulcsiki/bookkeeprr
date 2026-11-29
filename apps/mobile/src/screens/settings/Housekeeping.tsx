import { useEffect } from 'react';
import { View } from 'react-native';
import { Play } from 'lucide-react-native';
import { Button, Card, Lead, NumberStepper, SaveBar, toast, useDirty } from '@/components/kit';
import { apiErrorMessage } from '@/api/error-message';
import { useHousekeeping, useRunHousekeeping, useSaveHousekeeping } from '@/api/hooks';
import type { HousekeepingOverview } from '@/api/schemas';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

interface Draft {
  daily: number;
  monthly: number;
  done: number;
  failed: number;
  audit: number;
  logs: number;
  best: number;
  forget: number;
}

const seed = (h: HousekeepingOverview): Draft => ({
  daily: h.backups.daily,
  monthly: h.backups.monthlyDay1,
  done: h.jobs.terminalDays,
  failed: h.jobs.errorDays,
  audit: h.visibility.auditRetentionDays,
  logs: h.visibility.logRetentionDays,
  best: h.releases.keepPerSeries,
  forget: h.releases.olderThanDays,
});

export default function Housekeeping() {
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const q = useHousekeeping();
  const run = useRunHousekeeping();
  const saveJobs = useSaveHousekeeping('jobs');
  const saveBackups = useSaveHousekeeping('backups');
  const saveVisibility = useSaveHousekeeping('visibility');
  const saveReleases = useSaveHousekeeping('releases');
  const saved = q.data ? seed(q.data) : null;
  const form = useDirty<Draft>(
    saved ?? {
      daily: 14,
      monthly: 12,
      done: 30,
      failed: 90,
      audit: 30,
      logs: 7,
      best: 30,
      forget: 90,
    },
  );
  const { dirty, rebase } = form;
  const seedKey = saved ? JSON.stringify(saved) : '';
  useEffect(() => {
    if (saved && !dirty) rebase(saved);
    // Re-seed from the server only while the form is clean.
  }, [seedKey]);
  const d = form.v;
  const saving =
    saveJobs.isPending ||
    saveBackups.isPending ||
    saveVisibility.isPending ||
    saveReleases.isPending;

  const onSave = gate(async () => {
    if (!saved) return;
    const changed = (...keys: (keyof Draft)[]) => keys.some((k) => d[k] !== saved[k]);
    try {
      // One PATCH per server section; only the sections that changed.
      if (changed('daily', 'monthly')) {
        await saveBackups.mutateAsync({ daily: d.daily, monthlyDay1: d.monthly });
      }
      if (changed('done', 'failed')) {
        await saveJobs.mutateAsync({ terminalDays: d.done, errorDays: d.failed });
      }
      if (changed('audit', 'logs')) {
        await saveVisibility.mutateAsync({ auditRetentionDays: d.audit, logRetentionDays: d.logs });
      }
      if (changed('best', 'forget')) {
        await saveReleases.mutateAsync({ keepPerSeries: d.best, olderThanDays: d.forget });
      }
      form.commit();
      toast({ message: 'Housekeeping saved. Applies on the next run.', tone: 'ok' });
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't save housekeeping."), tone: 'err' });
    }
  });

  const onRun = gate(async () => {
    try {
      await run.mutateAsync();
      toast({ message: 'Housekeeping finished', tone: 'ok' });
    } catch (e) {
      toast({ message: apiErrorMessage(e, 'Housekeeping failed.'), tone: 'err' });
    }
  });

  const step = (key: keyof Draft) => (v: number) => form.set({ [key]: Math.round(v) });

  return (
    <LibraryPage
      title="Housekeeping"
      testID="screen-housekeeping"
      readonlyTestID="housekeeping-readonly-note"
      offlineMessage="Housekeeping settings load again when you reconnect."
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={online ? null : 'Reconnect to save'}
            saving={saving}
            onDiscard={form.discard}
            onSave={() => void onSave()}
          />
        ) : undefined
      }
    >
      <Lead>Takes a database backup and prunes old rows every day at 03:00.</Lead>
      <View style={{ marginTop: 16 }}>
        <Button
          testID="housekeeping-run"
          label={run.isPending ? 'Running...' : 'Run now'}
          icon={Play}
          variant="secondary"
          size="lg"
          loading={run.isPending}
          disabled={!online}
          onPress={() => void onRun()}
        />
      </View>
      <SettingsQueryState
        testID="housekeeping"
        online={online}
        isLoading={q.isLoading}
        isError={q.isError}
        hasData={q.data !== undefined}
        onRetry={() => void q.refetch()}
        errorTitle="Couldn't load housekeeping settings"
        skeletonHeight={300}
      >
        <View style={{ gap: 20, marginTop: 20 }}>
          <Card
            title="Database backups"
            desc="Daily snapshots in the config folder. Snapshots from the 1st of each month are kept separately."
            testID="hk-backups"
          >
            <NumberStepper
              testID="hk-backups-daily"
              label="Daily backups to keep"
              unit="days"
              hint="0 turns daily backups off."
              value={d.daily}
              onChange={step('daily')}
              min={0}
              max={365}
            />
            <NumberStepper
              testID="hk-backups-monthlyDay1"
              label="Monthly backups to keep"
              unit="mo"
              hint="0 turns them off."
              value={d.monthly}
              onChange={step('monthly')}
              min={0}
              max={365}
            />
          </Card>

          <Card
            title="History to keep"
            desc="Older rows and rotated log files are deleted on the next run."
            testID="hk-history"
          >
            <NumberStepper
              testID="hk-jobs-terminalDays"
              label="Finished tasks"
              unit="days"
              value={d.done}
              onChange={step('done')}
              min={1}
              max={3650}
            />
            <NumberStepper
              testID="hk-jobs-errorDays"
              label="Failed tasks"
              unit="days"
              hint="Kept longer so you can look into problems."
              value={d.failed}
              onChange={step('failed')}
              min={1}
              max={3650}
            />
            <NumberStepper
              testID="hk-visibility-auditRetentionDays"
              label="Audit log"
              unit="days"
              value={d.audit}
              onChange={step('audit')}
              min={1}
              max={3650}
            />
            <NumberStepper
              testID="hk-visibility-logRetentionDays"
              label="Log files"
              unit="days"
              value={d.logs}
              onChange={step('logs')}
              min={1}
              max={365}
            />
          </Card>

          <Card
            title="Cached releases"
            desc="Search results bookkeeprr remembers. Releases linked to a download are always kept."
            testID="hk-releases"
          >
            <NumberStepper
              testID="hk-releases-keepPerSeries"
              label="Always keep the best"
              unit="/series"
              hint="Highest-scored releases per series, whatever their age."
              value={d.best}
              onChange={step('best')}
              min={0}
              max={10000}
            />
            <NumberStepper
              testID="hk-releases-olderThanDays"
              label="Forget the rest after"
              unit="days"
              value={d.forget}
              onChange={step('forget')}
              min={1}
              max={3650}
            />
          </Card>
        </View>
      </SettingsQueryState>
    </LibraryPage>
  );
}
