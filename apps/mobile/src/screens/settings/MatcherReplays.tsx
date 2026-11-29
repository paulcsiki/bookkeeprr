import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AlertTriangle, ChevronRight, History } from 'lucide-react-native';
import { Badge, EmptyState, Lead, Skeleton } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useMatcherReplays } from '@/api/hooks';
import type { ReplayRun } from '@/api/schemas';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { relativeTime, windowLabel } from '@/features/settings/matcher/format';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { useIsOnline } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

/** "Last 90 days" / "All retained" for a run's window. */
export const runWindow = (run: ReplayRun) => {
  const w = windowLabel(run);
  return w === 'all retained' ? 'All retained' : `Last ${run.windowDays} days`;
};

export const runTone = (status: ReplayRun['status']) =>
  status === 'completed' ? 'ok' : status === 'failed' ? 'err' : 'neutral';

/** Past replays of the matcher, newest first. */
export default function MatcherReplays() {
  const t = useTokens();
  const navigation = useNavigation<Nav>();
  const online = useIsOnline();
  const q = useMatcherReplays();
  // Pull to refresh shows its own spinner; the background poll stays quiet.
  const [pulling, setPulling] = useState(false);
  const pull = () => {
    setPulling(true);
    void q.refetch().finally(() => setPulling(false));
  };
  const runs = q.data?.runs ?? [];
  return (
    <LibraryPage
      title="Replay history"
      testID="screen-matcher-replays"
      readonlyTestID="matcher-replays-readonly-note"
      refreshing={pulling}
      onRefresh={pull}
    >
      <Lead>
        Past matcher replays, newest first. Open a run to review the decisions that changed.
      </Lead>
      {!online && !q.data ? (
        <SettingsOfflineState />
      ) : q.isLoading ? (
        <View testID="replay-history-loading" style={{ marginTop: 16 }}>
          <Skeleton variant="card" height={200} />
        </View>
      ) : q.isError && !q.data ? (
        <EmptyState
          layout="screen"
          variant="err"
          icon={AlertTriangle}
          title="Couldn't load replay history"
          body="The server didn't answer. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void q.refetch()}
          actionTestID="replay-history-retry"
          testID="replay-history-error"
        />
      ) : runs.length === 0 ? (
        <View style={{ marginTop: 16 }}>
          <EmptyState
            variant="muted"
            icon={History}
            title="No replays yet"
            body="Run a replay from Release matching to re-score past releases against your current settings."
            testID="replay-history-empty"
          />
        </View>
      ) : (
        <View
          testID="replay-history-list"
          style={{
            marginTop: 16,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.surface,
            overflow: 'hidden',
          }}
        >
          {runs.map((run, i) => (
            <Pressable
              key={run.id}
              testID={`replay-run-${run.id}`}
              accessibilityRole="button"
              onPress={() => navigation.navigate('MatcherRun', { runId: run.id })}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 64,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: t.border,
                backgroundColor: pressed ? t.hover : 'transparent',
              })}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
                    Run #{run.id}
                  </Text>
                  <Badge tone={runTone(run.status)}>{run.status.toUpperCase()}</Badge>
                </View>
                <Text style={[text.monoSm, { fontSize: 11.5, color: t.textMuted }]}>
                  {runWindow(run)} · {run.releasesTotal} evaluated · {run.releasesFlipped} flipped ·{' '}
                  {run.releasesRescored} rescored · {relativeTime(run.triggeredAt)}
                </Text>
                {run.errorMessage ? (
                  <Text style={[text.monoSm, { fontSize: 11.5, color: t.err }]}>
                    {run.errorMessage}
                  </Text>
                ) : null}
              </View>
              <ChevronRight size={16} color={t.textMuted} />
            </Pressable>
          ))}
        </View>
      )}
    </LibraryPage>
  );
}
