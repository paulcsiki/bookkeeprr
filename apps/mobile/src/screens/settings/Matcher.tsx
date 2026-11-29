import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { History, Play, RotateCcw, Sparkles } from 'lucide-react-native';
import {
  Button,
  Card,
  Field,
  Lead,
  ListGroup,
  ListRow,
  NumberStepper,
  SaveBar,
  Segmented,
  SwitchRow,
  toast,
  useDirty,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import {
  useAutoGrab,
  useMatcher,
  useMatcherReplays,
  useRunReplay,
  useSaveAdultFilter,
  useSaveMatcherWeights,
  useSetAutoReplay,
  type ReplayWindow,
} from '@/api/hooks';
import type { MatcherWeights } from '@/api/schemas';
import { ChipListField } from '@/features/settings/library/ChipListField';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { relativeTime } from '@/features/settings/matcher/format';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

interface Draft {
  group: number;
  drop: number;
  batch: number;
  seeder: number;
  trusted: number;
  remake: number;
  adult: boolean;
  cats: string[];
}

const DEFAULT_SCORING = { group: 100, drop: 10, batch: 30, seeder: 5, trusted: 10, remake: -15 };

const WEIGHT_KEYS = {
  group: 'groupTopWeight',
  drop: 'groupStepDown',
  batch: 'batchBonus',
  seeder: 'seederMultiplier',
  trusted: 'trustedBonus',
  remake: 'remakePenalty',
} as const;

type ScoreKey = keyof typeof WEIGHT_KEYS;
const SCORE_KEYS = Object.keys(WEIGHT_KEYS) as ScoreKey[];

type Look = '30' | '90' | '180' | 'all';
const LOOK_DAYS: Record<Look, ReplayWindow> = { '30': 30, '90': 90, '180': 180, all: null };

const SCORING: {
  key: ScoreKey;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step?: number;
}[] = [
  {
    key: 'group',
    label: 'Preferred group bonus',
    hint: 'Your top-ranked release group.',
    min: 0,
    max: 1000,
    step: 5,
  },
  {
    key: 'drop',
    label: 'Drop per group rank',
    hint: 'Each lower-ranked group gets this much less.',
    min: 0,
    max: 100,
  },
  {
    key: 'batch',
    label: 'Complete batch bonus',
    hint: 'Packs that cover a whole range.',
    min: 0,
    max: 1000,
    step: 5,
  },
  {
    key: 'seeder',
    label: 'Seeder weight',
    hint: 'Multiplies the log of the seeder count.',
    min: 0,
    max: 100,
  },
  { key: 'trusted', label: 'Trusted uploader bonus', min: 0, max: 1000 },
  {
    key: 'remake',
    label: 'Remake penalty',
    hint: 'Must be 0 or negative.',
    min: -1000,
    max: 0,
    step: 5,
  },
];

export default function Matcher() {
  const t = useTokens();
  const navigation = useNavigation<Nav>();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const q = useMatcher();
  const grab = useAutoGrab();
  const runs = useMatcherReplays();
  const saveWeights = useSaveMatcherWeights();
  const saveAdult = useSaveAdultFilter();
  const setAuto = useSetAutoReplay();
  const runReplay = useRunReplay();
  const [look, setLook] = useState<Look>('90');

  const data = q.data;
  const saved: Draft | null = data
    ? {
        group: data.weights.groupTopWeight,
        drop: data.weights.groupStepDown,
        batch: data.weights.batchBonus,
        seeder: data.weights.seederMultiplier,
        trusted: data.weights.trustedBonus,
        remake: data.weights.remakePenalty,
        adult: data.adultFilter.enabled,
        cats: data.adultFilter.blockedCategories,
      }
    : null;
  const form = useDirty<Draft>(saved ?? { ...DEFAULT_SCORING, adult: true, cats: [] });
  const { dirty, rebase } = form;
  const seedKey = saved ? JSON.stringify(saved) : '';
  useEffect(() => {
    if (saved && !dirty) rebase(saved);
    // Re-seed from the server only while the form is clean.
  }, [seedKey]);

  const d = form.v;
  const resetScoring = () => form.set({ ...DEFAULT_SCORING });

  const onSave = gate(async () => {
    if (!saved || !data) return;
    const weightsChanged = SCORE_KEYS.some((k) => d[k] !== saved[k]);
    const adultChanged =
      d.adult !== saved.adult || JSON.stringify(d.cats) !== JSON.stringify(saved.cats);
    try {
      let replay: { runId: number } | { error: string } | undefined;
      if (weightsChanged) {
        const body: MatcherWeights = { ...data.weights };
        for (const k of SCORE_KEYS) body[WEIGHT_KEYS[k]] = d[k];
        replay = (await saveWeights.mutateAsync(body)).autoReplayEnqueued ?? replay;
      }
      if (adultChanged) {
        const res = await saveAdult.mutateAsync({ enabled: d.adult, blockedCategories: d.cats });
        replay = res.autoReplayEnqueued ?? replay;
      }
      form.commit();
      if (replay && 'runId' in replay) {
        toast({
          message: 'Release matching saved',
          sub: `Replay #${replay.runId} started`,
          tone: 'ok',
        });
      } else if (replay) {
        toast({
          message: 'Release matching saved',
          sub: `The replay couldn't start: ${replay.error}`,
          tone: 'info',
        });
      } else {
        toast({ message: 'Release matching saved', tone: 'ok' });
      }
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't save release matching."), tone: 'err' });
    }
  });

  const onAutoReplay = gate(async (enabled: boolean) => {
    try {
      await setAuto.mutateAsync(enabled);
      toast({ message: enabled ? 'Replay after saving is on' : 'Replay after saving is off' });
    } catch (e) {
      toast({
        message: apiErrorMessage(e, `Couldn't turn replay after saving ${enabled ? 'on' : 'off'}.`),
        tone: 'err',
      });
    }
  });

  const onRun = gate(async () => {
    try {
      const r = await runReplay.mutateAsync(LOOK_DAYS[look]);
      toast({
        message: r.alreadyRunning ? 'A replay is already running' : 'Replay started',
        sub: r.runId !== null ? `Run #${r.runId}` : undefined,
        tone: r.alreadyRunning ? 'info' : 'ok',
      });
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't start the replay."), tone: 'err' });
    }
  });

  const latest = runs.data?.runs.find((r) => r.status === 'completed') ?? runs.data?.runs[0];
  const grabSub = grab.data
    ? `${grab.data.dryRun ? 'Dry run is on' : 'Dry run off'} · minimum ${data?.weights.minSeeders ?? 1} ${
        (data?.weights.minSeeders ?? 1) === 1 ? 'seeder' : 'seeders'
      }`
    : undefined;

  return (
    <LibraryPage
      title="Release matching"
      testID="screen-matcher"
      readonlyTestID="matcher-readonly-note"
      offlineMessage="Release matching loads again when you reconnect."
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={online ? null : 'Reconnect to save'}
            saving={saveWeights.isPending || saveAdult.isPending}
            onDiscard={form.discard}
            onSave={() => void onSave()}
          />
        ) : undefined
      }
    >
      <Lead>
        How releases are scored and which one is grabbed. Changes apply on the next indexer poll or
        search.
      </Lead>
      <SettingsQueryState
        testID="matcher"
        online={online}
        isLoading={q.isLoading}
        isError={q.isError}
        hasData={data !== undefined}
        onRetry={() => void q.refetch()}
        errorTitle="Couldn't load release matching"
        skeletonHeight={320}
      >
        <View style={{ gap: 20, marginTop: 20 }}>
          <ListGroup first>
            <ListRow
              testID="matcher-row-auto-grab"
              icon={Sparkles}
              tint="audio"
              label="Automatic grabbing"
              sub={grabSub}
              onPress={() => navigation.navigate('AutoGrab')}
            />
          </ListGroup>

          <Card
            title="Scoring"
            desc="Points added to each release; the highest score wins."
            testID="matcher-scoring"
            action={
              <Pressable
                testID="matcher-scoring-reset"
                accessibilityRole="button"
                onPress={resetScoring}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 }}
              >
                <RotateCcw size={14} color={t.primary} />
                <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.primary }}>
                  Reset
                </Text>
              </Pressable>
            }
          >
            {SCORING.map((s) => (
              <NumberStepper
                key={s.key}
                testID={`matcher-weight-${WEIGHT_KEYS[s.key]}`}
                label={s.label}
                hint={s.hint}
                value={d[s.key]}
                onChange={(v) => form.set({ [s.key]: Math.round(v) })}
                min={s.min}
                max={s.max}
                step={s.step ?? 1}
              />
            ))}
          </Card>

          <Card title="Adult content" testID="matcher-adult">
            <SwitchRow
              testID="matcher-adult-enabled"
              label="Skip adult releases"
              hint="Releases in the blocked categories are never matched."
              on={d.adult}
              onChange={(adult) => form.set({ adult })}
            />
            <ChipListField
              testID="matcher-adult-categories"
              label="Blocked categories"
              hint="Indexer category ids. The defaults block the nyaa adult categories."
              placeholder="Add category id"
              value={d.cats}
              onChange={(cats) => form.set({ cats })}
              disabled={!d.adult}
            />
          </Card>

          <Card
            title="Replay matcher"
            desc="Re-score past releases with your current settings, then review and grab the decisions that change."
            testID="matcher-replay"
            action={
              <Pressable
                testID="matcher-replay-history"
                accessibilityRole="button"
                onPress={() => navigation.navigate('MatcherReplays')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 }}
              >
                <History size={14} color={t.primary} />
                <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.primary }}>
                  History
                </Text>
              </Pressable>
            }
          >
            <Field label="Look back">
              <Segmented
                size="sm"
                label="Look back"
                testID="matcher-look"
                value={look}
                onChange={setLook}
                options={[
                  { value: '30', label: '30d' },
                  { value: '90', label: '90d' },
                  { value: '180', label: '180d' },
                  { value: 'all', label: 'All' },
                ]}
              />
            </Field>
            <SwitchRow
              testID="matcher-auto-replay"
              label="Replay after saving"
              hint="Runs a 90-day replay whenever scoring or the adult filter changes."
              on={data?.autoReplay ?? false}
              onChange={(v) => void onAutoReplay(v)}
              disabled={setAuto.isPending}
            />
            <Button
              testID="matcher-run-replay"
              label={runReplay.isPending ? 'Starting...' : 'Run replay'}
              icon={Play}
              variant="secondary"
              size="lg"
              disabled={dirty || !online}
              loading={runReplay.isPending}
              onPress={() => void onRun()}
            />
            {dirty ? (
              <Text style={[text.rowSub, { marginTop: -8, color: t.textMuted }]}>
                A replay uses the saved settings. Save your changes first.
              </Text>
            ) : null}
            {latest ? (
              <ListGroup first>
                <ListRow
                  testID="matcher-latest-run"
                  label="Latest results"
                  sub={`Run #${latest.id} · ${relativeTime(latest.triggeredAt)} · ${latest.releasesFlipped} flipped · ${latest.releasesRescored} rescored`}
                  onPress={() => navigation.navigate('MatcherRun', { runId: latest.id })}
                />
              </ListGroup>
            ) : null}
          </Card>
        </View>
      </SettingsQueryState>
    </LibraryPage>
  );
}
