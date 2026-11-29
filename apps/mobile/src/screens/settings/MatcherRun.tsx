import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { AlertTriangle, Check } from 'lucide-react-native';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Eyebrow,
  Lead,
  Segmented,
  Skeleton,
  toast,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import { useAdoptReplay, useMatcherReplayDetail } from '@/api/hooks';
import type { ReplayDiffRow } from '@/api/schemas';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { relativeTime } from '@/features/settings/matcher/format';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';
import { runTone, runWindow } from './MatcherReplays';

type Tab = 'flipped' | 'rescored';

// A flipped decision that now grabs and was not adopted yet can be grabbed.
const adoptable = (r: ReplayDiffRow) =>
  r.changedKind === 'flipped' && r.newWouldGrab && r.adoptedAt === null;

function badgeFor(r: ReplayDiffRow): { label: string; tone: 'primary' | 'ok' | 'neutral' } {
  if (r.adoptedAt) return { label: 'adopted', tone: 'ok' };
  if (r.changedKind === 'flipped') {
    return r.newWouldGrab
      ? { label: 'now grabs', tone: 'primary' }
      : { label: 'no longer grabs', tone: 'neutral' };
  }
  return { label: 'rescored', tone: 'neutral' };
}

/** One replay run: what changed, with the flipped decisions you can grab. */
export default function MatcherRun() {
  const t = useTokens();
  const route = useRoute<RouteProp<SettingsStackParamList, 'MatcherRun'>>();
  const runId = route.params.runId;
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const q = useMatcherReplayDetail(runId);
  const [pulling, setPulling] = useState(false);
  const pull = () => {
    setPulling(true);
    void q.refetch().finally(() => setPulling(false));
  };
  const adopt = useAdoptReplay(runId);
  const [tab, setTab] = useState<Tab>('flipped');
  const [sel, setSel] = useState<ReadonlySet<number>>(new Set());

  const run = q.data?.run;
  const rows = q.data?.rows ?? [];
  const flipped = rows.filter((r) => r.changedKind === 'flipped');
  const rescored = rows.filter((r) => r.changedKind === 'rescored');
  const shown = tab === 'flipped' ? flipped : rescored;

  const toggle = (id: number) =>
    setSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const grab = gate(async () => {
    const ids = [...sel];
    try {
      const res = await adopt.mutateAsync(ids);
      setSel(new Set());
      if (res.failed.length > 0) {
        toast({
          message: `Grabbed ${res.adopted}, ${res.failed.length} failed`,
          sub: res.failed[0]!.error,
          tone: 'err',
        });
      } else {
        toast({
          message: `Grabbed ${res.adopted} ${res.adopted === 1 ? 'release' : 'releases'}`,
          tone: 'ok',
        });
      }
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't grab those releases."), tone: 'err' });
    }
  });

  return (
    <LibraryPage
      title={`Replay run #${runId}`}
      testID="screen-matcher-run"
      readonlyTestID="matcher-run-readonly-note"
      refreshing={pulling}
      onRefresh={pull}
    >
      <Lead>
        Decisions that change under this run&apos;s weights and filter. Grab the flipped releases
        you want.
      </Lead>
      {!online && !q.data ? (
        <SettingsOfflineState />
      ) : q.isLoading ? (
        <View testID="replay-detail-loading" style={{ marginTop: 16 }}>
          <Skeleton variant="card" height={200} />
        </View>
      ) : q.isError && !q.data ? (
        <EmptyState
          layout="screen"
          variant="err"
          icon={AlertTriangle}
          title="Couldn't load this run"
          body="The server didn't answer. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void q.refetch()}
          actionTestID="replay-detail-retry"
          testID="replay-detail-error"
        />
      ) : run ? (
        <View style={{ marginTop: 20 }}>
          <Card
            title="Run summary"
            testID="replay-detail"
            action={<Badge tone={runTone(run.status)}>{run.status.toUpperCase()}</Badge>}
          >
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  ['Window', `${runWindow(run)} · ${run.releasesTotal} evaluated`],
                  ['Triggered', relativeTime(run.triggeredAt)],
                  ['Completed', run.completedAt ? relativeTime(run.completedAt) : '-'],
                  ['Scope', run.seriesId === null ? 'All series' : `Series #${run.seriesId}`],
                ] as const
              ).map(([k, v]) => (
                <View
                  key={k}
                  style={{
                    flexBasis: '48%',
                    flexGrow: 1,
                    borderRadius: 12,
                    backgroundColor: t.elevated,
                    padding: 10,
                  }}
                >
                  <Eyebrow>{k}</Eyebrow>
                  <Text style={[text.body, { marginTop: 2, fontSize: 13.5, color: t.text }]}>
                    {v}
                  </Text>
                </View>
              ))}
            </View>
            {run.errorMessage ? (
              <Text testID="replay-detail-error-message" style={[text.monoSm, { color: t.err }]}>
                {run.errorMessage}
              </Text>
            ) : null}
          </Card>

          <View style={{ marginTop: 16 }}>
            <Segmented
              size="sm"
              label="Decisions"
              testID="replay-tabs"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'flipped', label: `Flipped (${flipped.length})` },
                { value: 'rescored', label: `Rescored (${rescored.length})` },
              ]}
            />
          </View>

          {shown.length === 0 ? (
            <Text
              testID="replay-detail-empty"
              style={[text.body, { marginTop: 32, textAlign: 'center', color: t.textMuted }]}
            >
              {tab === 'flipped' ? 'No flipped decisions.' : 'No rescored decisions.'}
            </Text>
          ) : (
            <View
              style={{
                marginTop: 12,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surface,
                overflow: 'hidden',
              }}
            >
              {shown.map((r, i) => {
                const badge = badgeFor(r);
                const can = adoptable(r);
                const on = sel.has(r.id);
                return (
                  <View
                    key={r.id}
                    testID={`replay-detail-row-${r.id}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      padding: 14,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: t.border,
                    }}
                  >
                    {can ? (
                      <Pressable
                        testID={`replay-pick-${r.id}`}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={`Select ${r.release?.title ?? `release ${r.releaseId}`}`}
                        onPress={() => toggle(r.id)}
                        hitSlop={8}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          borderWidth: 2,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderColor: on ? t.primary : t.input,
                          backgroundColor: on ? t.primary : TRANSPARENT,
                        }}
                      >
                        {on ? <Check size={14} color={t.primaryFg} strokeWidth={3.5} /> : null}
                      </Pressable>
                    ) : null}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}
                      >
                        {r.release?.title ?? `release #${r.releaseId}`}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontFamily: fonts.sans.regular,
                          fontSize: 12.5,
                          color: t.textMuted,
                        }}
                      >
                        {r.release?.seriesTitle ?? 'Unknown series'} · {r.oldScore ?? '-'} {'->'}{' '}
                        {r.newScore ?? '-'}
                      </Text>
                    </View>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </View>
                );
              })}
            </View>
          )}

          {tab === 'flipped' && flipped.some(adoptable) ? (
            <View style={{ marginTop: 12 }}>
              <Button
                testID="replay-grab"
                label={`Grab ${sel.size} selected`}
                size="lg"
                disabled={sel.size === 0 || !online}
                loading={adopt.isPending}
                onPress={() => void grab()}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </LibraryPage>
  );
}
