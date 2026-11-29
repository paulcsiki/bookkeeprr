import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Link2 } from 'lucide-react-native';
import {
  Badge,
  Card,
  Field,
  Lead,
  NumberStepper,
  OfflineBanner,
  SaveBar,
  Screen,
  SecretField,
  Segmented,
  TestButton,
  TextField,
  Toggle,
  toast,
  type TestStatus,
} from '@/components/kit';
import { ChevronRight } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import {
  usePendingLinkCount,
  useSaveSuwayomiSettings,
  useSuwayomiSettings,
  useSuwayomiSources,
  useTestSuwayomi,
} from '@/api/hooks/useSuwayomi';
import { SECRET_MASK } from '@/api/schemas/sources';
import type { SuwayomiAuthMode } from '@/api/schemas/suwayomi';
import { AdminGate } from '@/features/settings/sources/common';
import { TorrentClientCards } from '@/features/settings/torrent/TorrentClientCards';
import { useTorrentClientForm } from '@/features/settings/torrent/useTorrentClientForm';
import { PreferredSources } from '@/features/settings/suwayomi/PreferredSources';
import { ORIGIN, type PreferredSource } from '@/features/settings/suwayomi/model';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Draft = {
  suwa: boolean;
  url: string;
  auth: SuwayomiAuthMode;
  suwaUser: string;
  suwaPw: string;
  preferred: PreferredSource[];
  perSeries: number;
  parallel: number;
};

/** Settings > Download clients: the torrent client (qBittorrent or rTorrent) and Suwayomi. */
export default function DownloadClients() {
  const t = useTokens();
  const nav = useNavigation<NativeStackNavigationProp<SettingsStackParamList>>();
  const online = useIsOnline();
  const { gate, disabledProps } = useOnlineGate();
  const tc = useTorrentClientForm();
  const suwaQ = useSuwayomiSettings();
  const saveSuwa = useSaveSuwayomiSettings();
  const testSuwa = useTestSuwayomi();

  const suwa = suwaQ.data;
  const loaded = tc.loaded && suwa !== undefined;
  const savedUrl = suwa?.baseUrl ?? '';
  const configured = suwa?.enabled === true && savedUrl !== '';
  const sourcesQ = useSuwayomiSources(savedUrl !== '');
  const pending = usePendingLinkCount(configured);

  const [base, setBase] = useState<Draft | null>(null);
  const [v, setV] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [suwaTest, setSuwaTest] = useState<{
    status: TestStatus;
    message: string;
    warning?: string | undefined;
  }>({ status: 'idle', message: '' });

  useEffect(() => {
    if (!suwa) return;
    const fresh: Draft = {
      suwa: suwa.enabled,
      url: suwa.baseUrl,
      auth: suwa.authMode,
      suwaUser: suwa.username,
      suwaPw: '',
      preferred: suwa.preferredSources,
      perSeries: suwa.maxEnqueuePerSeriesPerCycle,
      parallel: suwa.maxConcurrentDownloads,
    };
    // Seed once; later server changes only land while the form is clean.
    if (base === null || (v && JSON.stringify(v) === JSON.stringify(base))) {
      setBase(fresh);
      setV(fresh);
    }
  }, [suwa]);

  const patch = (p: Partial<Draft>) => setV((d) => (d ? { ...d, ...p } : d));
  const suwaDirty = base !== null && v !== null && JSON.stringify(base) !== JSON.stringify(v);
  const dirty = suwaDirty || tc.dirty;

  // The server drops the stored Suwayomi password when the address moves to another origin.
  const originChanged = v !== null && ORIGIN(v.url) !== ORIGIN(savedUrl);
  const suwaStored = suwa?.password === SECRET_MASK && !originChanged;
  const needsPwAgain =
    v !== null &&
    v.auth !== 'none' &&
    suwa?.password === SECRET_MASK &&
    originChanged &&
    v.suwaPw === '';

  async function save() {
    if (!base || !v) return;
    let saved = base;
    let rest = v;
    let notice: string | undefined;
    let tone: 'ok' | 'info' = 'ok';
    setSaving(true);
    try {
      if (tc.dirty) {
        // The torrent client first. A refused switch waits for its own
        // confirmation (or shows its message); nothing else is saved meanwhile.
        const r = await tc.save();
        if (!r.saved) return;
        notice = r.notice;
        tone = r.tone ?? 'ok';
      }
      const suwaKeys = ['suwa', 'url', 'auth', 'suwaUser', 'perSeries', 'parallel'] as const;
      const suwaChanged =
        suwaKeys.some((k) => v[k] !== base[k]) ||
        v.suwaPw !== '' ||
        JSON.stringify(v.preferred) !== JSON.stringify(base.preferred);
      if (suwaChanged) {
        try {
          const none = v.auth === 'none';
          await saveSuwa.mutateAsync({
            enabled: v.suwa,
            baseUrl: v.url.trim(),
            authMode: v.auth,
            username: none ? '' : v.suwaUser,
            password: none ? '' : v.suwaPw,
            preferredSources: v.preferred,
            maxEnqueuePerSeriesPerCycle: v.perSeries,
            maxConcurrentDownloads: v.parallel,
          });
          saved = {
            ...saved,
            suwa: v.suwa,
            url: v.url,
            auth: v.auth,
            suwaUser: v.suwaUser,
            preferred: v.preferred,
            perSeries: v.perSeries,
            parallel: v.parallel,
          };
          rest = { ...rest, suwaPw: '' };
        } catch (e) {
          toast({ message: `Suwayomi: ${apiErrorMessage(e, 'Could not save.')}`, tone: 'err' });
          setBase(saved);
          setV(rest);
          return;
        }
      }
      setBase(saved);
      setV(rest);
      toast({ message: 'Saved', sub: notice, tone });
    } finally {
      setSaving(false);
    }
  }

  function runSuwaTest() {
    if (!v) return;
    setSuwaTest({ status: 'busy', message: '' });
    testSuwa.mutate(
      {
        baseUrl: v.url.trim(),
        authMode: v.auth,
        username: v.auth === 'none' ? '' : v.suwaUser,
        ...(v.auth !== 'none' && v.suwaPw !== '' ? { password: v.suwaPw } : {}),
      },
      {
        onSuccess: (r) =>
          setSuwaTest(
            r.ok
              ? {
                  status: 'ok',
                  message: `Connected: Suwayomi ${r.version ?? ''}, ${r.sourceCount ?? 0} sources`,
                  warning: r.warning,
                }
              : { status: 'fail', message: r.error ?? 'Connection failed.' },
          ),
        onError: (e) =>
          setSuwaTest({ status: 'fail', message: apiErrorMessage(e, 'Connection test failed.') }),
      },
    );
  }

  const sourcesStatus =
    savedUrl === ''
      ? 'no-url'
      : sourcesQ.isError
        ? 'error'
        : sourcesQ.data === undefined
          ? 'loading'
          : 'ready';

  return (
    <Screen
      testID="screen-qbittorrent"
      title="Download clients"
      back={{ label: 'Settings', onPress: () => nav.goBack() }}
      banner={
        online ? undefined : (
          <OfflineBanner message="Download clients open again when you reconnect." />
        )
      }
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={tc.error}
            saving={saving}
            onDiscard={() => {
              if (base) setV(base);
              tc.discard();
              setSuwaTest({ status: 'idle', message: '' });
            }}
            onSave={gate(() => void save())}
          />
        ) : undefined
      }
    >
      <AdminGate what="Download client settings" testID="qbt-readonly-note">
        <View style={{ gap: 20 }}>
          <Lead>
            A torrent client downloads volumes, issues, books and audiobooks. Suwayomi downloads
            manga and comic chapters from online sources.
          </Lead>
          <SettingsQueryState
            testID="qbt"
            online={online}
            isLoading={tc.query.isLoading || suwaQ.isLoading}
            isError={tc.query.isError || suwaQ.isError}
            hasData={loaded && v !== null}
            onRetry={() => {
              void tc.query.refetch();
              void suwaQ.refetch();
            }}
            errorTitle="Couldn't load the download clients"
            skeletonHeight={300}
          >
            {v ? (
              <>
                <TorrentClientCards tc={tc} />

                <Card
                  testID="suwa-card"
                  title="Suwayomi"
                  desc={
                    v.suwa
                      ? 'Downloads manga and comic chapters as they come out online.'
                      : 'Off: settings are kept but not used.'
                  }
                  action={
                    <Toggle
                      testID="suwa-enabled"
                      accessibilityLabel="Enable Suwayomi"
                      on={v.suwa}
                      onChange={(x) => patch({ suwa: x })}
                    />
                  }
                >
                  {v.suwa ? (
                    <>
                      <TextField
                        testID="suwa-url"
                        label="Server URL"
                        value={v.url}
                        onChangeText={(x) => {
                          patch({ url: x });
                          setSuwaTest({ status: 'idle', message: '' });
                        }}
                        placeholder="http://suwayomi:4567"
                        keyboardType="url"
                        mono
                      />
                      <Field
                        label="Sign-in"
                        hint="Use Basic auth or UI login in Suwayomi; simple login isn't supported."
                      >
                        <Segmented<SuwayomiAuthMode>
                          testID="suwa-auth"
                          label="Sign-in"
                          size="sm"
                          value={v.auth}
                          onChange={(x) => {
                            patch({ auth: x });
                            setSuwaTest({ status: 'idle', message: '' });
                          }}
                          options={[
                            { value: 'none', label: 'None' },
                            { value: 'basic', label: 'Basic auth' },
                            { value: 'ui_login', label: 'UI login' },
                          ]}
                        />
                      </Field>
                      {v.auth !== 'none' ? (
                        <>
                          <TextField
                            testID="suwa-username"
                            label="Username"
                            value={v.suwaUser}
                            onChangeText={(x) => {
                              patch({ suwaUser: x });
                              setSuwaTest({ status: 'idle', message: '' });
                            }}
                          />
                          <SecretField
                            kind="password"
                            testID="suwa-password"
                            label="Password"
                            stored={suwaStored}
                            value={v.suwaPw}
                            onChangeText={(x) => {
                              patch({ suwaPw: x });
                              setSuwaTest({ status: 'idle', message: '' });
                            }}
                            hint={
                              needsPwAgain
                                ? 'A new server address needs the password again.'
                                : undefined
                            }
                          />
                        </>
                      ) : null}
                      <TestButton
                        testID="suwa-test"
                        label="Test connection"
                        status={suwaTest.status}
                        disabled={disabledProps.disabled || v.url.trim() === ''}
                        onPress={gate(runSuwaTest)}
                        okMessage={suwaTest.message}
                        failMessage={suwaTest.message}
                      />
                      {suwaTest.status === 'ok' && suwaTest.warning === 'enable-download-as-cbz' ? (
                        <Text testID="suwa-cbz-warning" style={[text.rowSub, { color: t.warn }]}>
                          Turn on &quot;Download as CBZ&quot; in Suwayomi&apos;s settings.
                        </Text>
                      ) : null}
                      <PreferredSources
                        value={v.preferred}
                        onChange={(next) => patch({ preferred: next })}
                        installed={sourcesQ.data}
                        status={sourcesStatus}
                        error={
                          sourcesQ.isError
                            ? apiErrorMessage(sourcesQ.error, 'Could not load the sources.')
                            : undefined
                        }
                        onRefresh={() => void sourcesQ.refetch()}
                        refreshing={sourcesQ.isFetching}
                        disabled={disabledProps.disabled}
                      />
                      <NumberStepper
                        testID="suwa-per"
                        label="Chapters per series each run"
                        value={v.perSeries}
                        onChange={(x) => patch({ perSeries: x })}
                        min={1}
                        max={100}
                      />
                      <NumberStepper
                        testID="suwa-parallel"
                        label="Downloads at the same time"
                        value={v.parallel}
                        onChange={(x) => patch({ parallel: x })}
                        min={1}
                        max={50}
                      />
                      <Pressable
                        testID="suwa-links"
                        accessibilityRole="button"
                        onPress={() => nav.navigate('SuwayomiLinks')}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          minHeight: 56,
                          paddingHorizontal: 12,
                          borderRadius: 12,
                          backgroundColor: pressed ? t.hover : t.elevated,
                        })}
                      >
                        <Link2 size={18} color={t.textMuted} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text
                            style={[
                              text.rowLabel,
                              { fontFamily: fonts.sans.medium, color: t.text },
                            ]}
                          >
                            Series links
                          </Text>
                          <Text style={[text.rowSub, { color: t.textMuted }]}>
                            Each series is matched to a source title first.
                          </Text>
                        </View>
                        {pending > 0 ? (
                          <Badge testID="suwa-links-badge" tone="warn">
                            {`${pending} to review`}
                          </Badge>
                        ) : null}
                        <ChevronRight size={16} color={t.textMuted} />
                      </Pressable>
                    </>
                  ) : null}
                </Card>
              </>
            ) : null}
          </SettingsQueryState>
        </View>
      </AdminGate>
    </Screen>
  );
}
