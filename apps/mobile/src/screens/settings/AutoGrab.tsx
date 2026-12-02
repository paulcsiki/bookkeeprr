import { useEffect } from 'react';
import { View } from 'react-native';
import {
  Banner,
  Card,
  Lead,
  NumberStepper,
  SaveBar,
  SwitchRow,
  toast,
  useDirty,
} from '@/components/kit';
import { apiErrorMessage } from '@/api/error-message';
import { useAutoGrab, useMatcher, useSaveAutoGrab, useSaveMatcherWeights } from '@/api/hooks';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

interface Draft {
  dryRun: boolean;
  stallTimeoutMinutes: number;
  minSeeders: number;
}

/** Bounds of the stall timeout, as the server validates them. */
const STALL_MIN = 5;
const STALL_MAX = 1440;

export default function AutoGrab() {
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const grab = useAutoGrab();
  const matcher = useMatcher();
  const saveGrab = useSaveAutoGrab();
  const saveWeights = useSaveMatcherWeights();

  const saved: Draft | null =
    grab.data && matcher.data
      ? {
          dryRun: grab.data.dryRun,
          stallTimeoutMinutes: grab.data.stallTimeoutMinutes,
          minSeeders: matcher.data.weights.minSeeders,
        }
      : null;
  const form = useDirty<Draft>(saved ?? { dryRun: false, stallTimeoutMinutes: 30, minSeeders: 1 });
  const { dirty, rebase } = form;
  const seedKey = saved ? JSON.stringify(saved) : '';
  useEffect(() => {
    if (saved && !dirty) rebase(saved);
    // Re-seed from the server only while the form is clean.
  }, [seedKey]);

  const d = form.v;

  const onSave = gate(async () => {
    if (!saved || !matcher.data) return;
    try {
      // The two settings live behind different endpoints; save what changed.
      const grabPatch: { dryRun?: boolean; stallTimeoutMinutes?: number } = {};
      if (d.dryRun !== saved.dryRun) grabPatch.dryRun = d.dryRun;
      if (d.stallTimeoutMinutes !== saved.stallTimeoutMinutes) {
        grabPatch.stallTimeoutMinutes = d.stallTimeoutMinutes;
      }
      if (Object.keys(grabPatch).length > 0) await saveGrab.mutateAsync(grabPatch);
      if (d.minSeeders !== saved.minSeeders) {
        await saveWeights.mutateAsync({ ...matcher.data.weights, minSeeders: d.minSeeders });
      }
      form.commit();
      toast({ message: 'Automatic grabbing saved', tone: 'ok' });
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't save automatic grabbing."), tone: 'err' });
    }
  });

  return (
    <LibraryPage
      title="Automatic grabbing"
      testID="screen-auto-grab"
      readonlyTestID="autograb-readonly-note"
      offlineMessage="These settings load again when you reconnect."
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={online ? null : 'Reconnect to save'}
            saving={saveGrab.isPending || saveWeights.isPending}
            onDiscard={form.discard}
            onSave={() => void onSave()}
          />
        ) : undefined
      }
    >
      <Lead>
        bookkeeprr grabs the best release for monitored volumes and chapters when an indexer poll
        finds one. Scoring is under Release matching.
      </Lead>
      <SettingsQueryState
        testID="autograb"
        online={online}
        isLoading={grab.isLoading || matcher.isLoading}
        isError={grab.isError || matcher.isError}
        hasData={saved !== null}
        onRetry={() => {
          void grab.refetch();
          void matcher.refetch();
        }}
        errorTitle="Couldn't load automatic grabbing"
        skeletonHeight={220}
      >
        <View style={{ marginTop: 20 }}>
          <Card
            title="Automatic grabbing"
            tone={d.dryRun ? 'warn' : undefined}
            testID="autograb-card"
          >
            <SwitchRow
              testID="autograb-dryrun"
              label="Dry run"
              hint="Logs what would be grabbed to the Audit log without sending anything to the torrent client."
              on={d.dryRun}
              onChange={(dryRun) => form.set({ dryRun })}
            />
            {d.dryRun ? (
              <Banner tone="warn" testID="autograb-dryrun-note">
                Dry run is on. Nothing will be downloaded automatically.
              </Banner>
            ) : null}
            <NumberStepper
              testID="autograb-min-seeders"
              label="Minimum seeders"
              hint="Fewer seeders are skipped. 0 turns this off."
              value={d.minSeeders}
              onChange={(minSeeders) => form.set({ minSeeders: Math.round(minSeeders) })}
              min={0}
              max={10000}
            />
            <NumberStepper
              testID="autograb-stall-timeout"
              label="Stalled download timeout"
              unit="min"
              hint="A torrent that makes no progress for this long is failed and removed from the torrent client. Its downloaded data is kept. A release that stalls twice is never grabbed again."
              value={d.stallTimeoutMinutes}
              onChange={(v) =>
                form.set({
                  stallTimeoutMinutes: Math.min(STALL_MAX, Math.max(STALL_MIN, Math.round(v))),
                })
              }
              min={STALL_MIN}
              max={STALL_MAX}
              step={5}
            />
          </Card>
        </View>
      </SettingsQueryState>
    </LibraryPage>
  );
}
