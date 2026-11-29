import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AlertTriangle, ArrowUpCircle, Check, ExternalLink, RefreshCw } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Banner,
  Button,
  Card,
  Eyebrow,
  Field,
  Lead,
  OfflineBanner,
  Screen,
  Segmented,
  Spinner,
  SwitchRow,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import {
  useMe,
  useUpdatesSettings,
  useUpdateUpdatesSettings,
  useCheckUpdates,
  useSetDeploymentMode,
  type DeploymentMode,
} from '@/api/hooks';
import type { UpdatesConfig, UpdatesOverview } from '@/api/schemas';
import { AppConfig } from '@/lib/appConfig';
import { agoLabel, releaseNoteBlocks, uptimeLabel } from '@/features/settings/server/format';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

type Frequency = UpdatesConfig['frequency'];
type Behavior = UpdatesConfig['behavior'];

/** The build timestamp (ISO from BOOKKEEPRR_BUILT_AT) as a short date; non-dates pass through. */
function fmtBuiltAt(raw: string): string {
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return raw;
  return new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** How to install the new version for each way of running bookkeeprr. */
const INSTALL_HINT: Record<UpdatesOverview['deploymentMode'], { label: string; body: string }> = {
  docker: {
    label: 'Docker',
    body: 'Pull the new image and restart: docker compose pull && docker compose up -d',
  },
  kubernetes: {
    label: 'Kubernetes',
    body: 'Update via your orchestrator (Helm, ArgoCD, kubectl set image, etc.). bookkeeprr does not self-install in Kubernetes.',
  },
  standalone: {
    label: 'your deployment',
    body: 'Update method depends on how you deployed bookkeeprr. Install the new version the way you installed this one, then restart it.',
  },
};

/**
 * The override control's value for an effective mode. The overview reports
 * only the effective mode, so a container mode shows as that choice and a
 * plain process (never forceable) as Detect.
 */
function overrideOf(mode: UpdatesOverview['deploymentMode']): DeploymentMode {
  return mode === 'standalone' ? 'auto' : mode;
}

function Fact({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={{
        width: '48.5%',
        padding: 10,
        borderRadius: 12,
        backgroundColor: t.elevated,
        gap: 2,
      }}
    >
      <Eyebrow>{label}</Eyebrow>
      <Text selectable style={{ fontFamily: fonts.mono.regular, fontSize: 13, color: t.text }}>
        {value}
      </Text>
    </View>
  );
}

function ReleaseNotesSheet({
  open,
  onClose,
  version,
  published,
  body,
}: {
  open: boolean;
  onClose: () => void;
  version: string;
  published: string | null;
  body: string | null;
}) {
  const t = useTokens();
  const blocks = body ? releaseNoteBlocks(body) : [];
  return (
    <AdaptiveSheet
      selfScrolling
      testID="updates-notes-sheet"
      open={open}
      onClose={onClose}
      label="What's new"
      tall
      title={`What's new in ${version}`}
      {...(published ? { sub: `Released ${agoLabel(published)}` } : {})}
    >
      <ScrollView
        style={{ maxHeight: 420 }}
        contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24, gap: 8 }}
      >
        {blocks.length === 0 ? (
          <Text style={[text.body, { color: t.textMuted }]}>No release notes were published.</Text>
        ) : (
          blocks.map((b, i) =>
            b.kind === 'heading' ? (
              <View key={i} style={{ marginTop: i === 0 ? 0 : 8 }}>
                <Eyebrow>{b.text}</Eyebrow>
              </View>
            ) : b.kind === 'bullet' ? (
              <View key={i} style={{ flexDirection: 'row', gap: 8, paddingLeft: 4 }}>
                <Text style={[text.body, { color: t.textMuted }]}>{'•'}</Text>
                <Text style={[text.body, { flex: 1, color: t.text }]}>{b.text}</Text>
              </View>
            ) : (
              <Text key={i} style={[text.body, { color: t.text }]}>
                {b.text}
              </Text>
            ),
          )
        )}
      </ScrollView>
    </AdaptiveSheet>
  );
}

function UpdatesAdminView() {
  const t = useTokens();
  const q = useUpdatesSettings();
  const update = useUpdateUpdatesSettings();
  const check = useCheckUpdates();
  const setMode = useSetDeploymentMode();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const [notes, setNotes] = useState(false);

  const overview = q.data;
  // Changes save as they are made: show the choice at once, put it back if the
  // server refuses.
  const [draft, setDraft] = useState<UpdatesConfig | null>(null);
  const [mode, setModeLocal] = useState<DeploymentMode | null>(null);
  useEffect(() => {
    if (overview) {
      setDraft(overview.config);
      setModeLocal(overrideOf(overview.deploymentMode));
    }
  }, [overview]);

  function change(patch: Partial<UpdatesConfig>) {
    if (!overview || !draft) return;
    setDraft({ ...draft, ...patch });
    update.mutate(patch, { onError: () => setDraft(overview.config) });
  }

  const checkResult = check.data;
  const fresh = checkResult?.kind === 'state' ? checkResult.state : null;
  const state = fresh ?? overview?.state;
  const fetchError = state?.fetchError ?? null;
  const checking = check.isPending;

  return (
    <SettingsQueryState
      testID="updates"
      online={online}
      isLoading={q.isLoading}
      isError={q.isError}
      hasData={overview !== undefined}
      onRetry={() => void q.refetch()}
      errorTitle="Couldn't load update settings"
      skeletonHeight={220}
    >
      {overview && state && draft ? (
        <>
          <Lead>
            bookkeeprr checks GitHub for new releases. It never installs itself; you get the right
            command for how you run it.
          </Lead>
          <View style={{ marginTop: 16, gap: 16 }}>
            <Card
              testID="updates-hero"
              gap={14}
              style={{
                borderColor: checking
                  ? t.border
                  : fetchError
                    ? t.err
                    : overview.updateAvailable
                      ? t.primary
                      : t.border,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                {checking ? (
                  <Spinner />
                ) : fetchError ? (
                  <AlertTriangle size={24} color={t.err} />
                ) : overview.updateAvailable ? (
                  <ArrowUpCircle size={24} color={t.primary} />
                ) : (
                  <Check size={24} color={t.ok} />
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    testID={
                      overview.updateAvailable && !checking ? 'updates-app-available' : undefined
                    }
                    style={{ fontFamily: fonts.display.semibold, fontSize: 19, color: t.text }}
                  >
                    {checking
                      ? 'Checking GitHub...'
                      : fetchError
                        ? "Couldn't check for updates"
                        : overview.updateAvailable
                          ? `${state.latestVersion ?? 'A new version'} is available`
                          : "You're up to date"}
                  </Text>
                  <Text
                    testID="updates-hero-sub"
                    style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                  >
                    {fetchError && !checking
                      ? fetchError
                      : `Running v${overview.buildInfo.version} (${overview.buildInfo.commit.slice(0, 7)})${
                          state.fetchedAt ? ` · checked ${agoLabel(state.fetchedAt)}` : ''
                        }`}
                  </Text>
                </View>
              </View>
              {overview.updateAvailable && !checking && !fetchError ? (
                <View style={{ gap: 10 }}>
                  <Eyebrow>{`How to install · ${INSTALL_HINT[overview.deploymentMode].label}`}</Eyebrow>
                  <Text
                    testID="updates-install-hint"
                    style={[text.body, { fontSize: 13.5, color: t.textMuted }]}
                  >
                    {INSTALL_HINT[overview.deploymentMode].body}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      testID="updates-whats-new"
                      label="What's new"
                      variant="secondary"
                      size="sm"
                      style={{ flex: 1 }}
                      onPress={() => setNotes(true)}
                    />
                    {state.latestReleaseUrl ? (
                      <Button
                        testID="updates-github"
                        label="GitHub"
                        icon={ExternalLink}
                        variant="secondary"
                        size="sm"
                        style={{ flex: 1 }}
                        onPress={() => void Linking.openURL(state.latestReleaseUrl!)}
                      />
                    ) : null}
                  </View>
                </View>
              ) : null}
              {checkResult?.kind === 'rate-limited' ? (
                <Banner tone="info" testID="updates-check-ratelimit">
                  {`Checked recently - try again in ${checkResult.retryAfterSeconds}s.`}
                </Banner>
              ) : null}
              {check.isError ? (
                <Banner tone="err" testID="updates-check-error">
                  Couldn&apos;t check for updates.
                </Banner>
              ) : null}
              <Button
                testID="updates-check-now"
                label={checking ? 'Checking…' : 'Check now'}
                icon={RefreshCw}
                variant="secondary"
                loading={checking}
                disabled={!online}
                onPress={gate(() => check.mutate())}
              />
            </Card>

            <Card title="Release channel" desc="Only stable releases are published today.">
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(
                  [
                    ['Stable', 'Current', true],
                    ['Beta', 'Coming soon', false],
                    ['Nightly', 'Coming soon', false],
                  ] as const
                ).map(([label, sub, on]) => (
                  <View
                    key={label}
                    testID={`updates-channel-${label.toLowerCase()}`}
                    style={{
                      flex: 1,
                      padding: 10,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: on ? t.primary : t.border,
                      backgroundColor: on ? t.elevated : t.surface,
                      opacity: on ? 1 : 0.5,
                    }}
                  >
                    <Text
                      style={{ fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}
                    >
                      {label}
                    </Text>
                    <Text style={[text.rowSub, { color: t.textMuted }]}>{sub}</Text>
                  </View>
                ))}
              </View>
            </Card>

            <Card title="Checking and notices" desc="Changes save as you make them.">
              <Field label="Check for updates">
                <Segmented<Frequency>
                  testID="updates-frequency"
                  label="Check for updates"
                  size="sm"
                  dense
                  value={draft.frequency}
                  onChange={gate((frequency: Frequency) => change({ frequency }))}
                  options={[
                    { value: 'off', label: 'Off' },
                    { value: 'hourly', label: 'Hourly' },
                    { value: 'daily', label: 'Daily' },
                    { value: 'weekly', label: 'Weekly' },
                  ]}
                />
              </Field>
              <Field
                label="When an update is ready"
                {...(draft.behavior !== 'notify'
                  ? { hint: "Not supported on this deployment yet, so you'll just be told." }
                  : {})}
              >
                <Segmented<Behavior>
                  testID="updates-behavior"
                  label="When an update is ready"
                  size="sm"
                  value={draft.behavior}
                  onChange={gate((behavior: Behavior) => change({ behavior }))}
                  options={[
                    { value: 'notify', label: 'Tell me' },
                    { value: 'auto-download', label: 'Download' },
                    { value: 'auto-install', label: 'Install' },
                  ]}
                />
              </Field>
              <SwitchRow
                testID="updates-toggle-changelog"
                label={'Show "What\'s new" after updating'}
                on={draft.showChangelogOnFirstLaunch}
                disabled={!online}
                onChange={(showChangelogOnFirstLaunch) => change({ showChangelogOnFirstLaunch })}
              />
              <SwitchRow
                testID="updates-toggle-integrations"
                label="Announce updates on Discord and Apprise"
                on={draft.notifyOnIntegrations}
                disabled={!online}
                onChange={(notifyOnIntegrations) => change({ notifyOnIntegrations })}
              />
              {update.isError ? (
                <Banner tone="err" testID="updates-save-error">
                  Couldn&apos;t save update settings.
                </Banner>
              ) : null}
            </Card>

            <Card title="How bookkeeprr is running">
              <Field
                label="Deployment"
                hint="Decides which update instructions you see. Override only if detection is wrong."
              >
                <Segmented<DeploymentMode>
                  testID="updates-deployment"
                  label="Deployment"
                  size="sm"
                  value={mode ?? overrideOf(overview.deploymentMode)}
                  onChange={gate((next: DeploymentMode) => {
                    setModeLocal(next);
                    setMode.mutate(next, {
                      onError: () => setModeLocal(overrideOf(overview.deploymentMode)),
                    });
                  })}
                  options={[
                    { value: 'auto', label: 'Detect' },
                    { value: 'docker', label: 'Docker' },
                    { value: 'kubernetes', label: 'Kubernetes' },
                  ]}
                />
              </Field>
              {setMode.isError ? (
                <Banner tone="err" testID="updates-deployment-error">
                  Couldn&apos;t set deployment mode.
                </Banner>
              ) : null}
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 8,
                  justifyContent: 'space-between',
                }}
              >
                <Fact
                  testID="fact-server"
                  label="Server"
                  value={`v${overview.buildInfo.version}`}
                />
                <Fact testID="fact-app" label="App" value={AppConfig.versionLabel} />
                <Fact testID="fact-commit" label="Commit" value={overview.buildInfo.commit} />
                <Fact
                  testID="fact-built"
                  label="Built"
                  value={fmtBuiltAt(overview.buildInfo.builtAt)}
                />
                <Fact testID="fact-runtime" label="Runtime" value={overview.buildInfo.runtime} />
                <Fact testID="fact-channel" label="Channel" value={overview.buildInfo.channel} />
                <Fact
                  testID="fact-uptime"
                  label="Uptime"
                  value={uptimeLabel(overview.buildInfo.uptime)}
                />
              </View>
            </Card>
          </View>
          <ReleaseNotesSheet
            open={notes}
            onClose={() => setNotes(false)}
            version={state.latestVersion ?? 'the new version'}
            published={state.latestPublishedAt}
            body={state.latestReleaseBody}
          />
        </>
      ) : null}
    </SettingsQueryState>
  );
}

export default function Updates() {
  const navigation = useNavigation();
  const me = useMe();
  const online = useIsOnline();
  const isAdmin = me.data?.role === 'admin';

  return (
    <Screen
      testID="screen-updates"
      title="Updates"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        isAdmin && !online ? (
          <OfflineBanner message="Updates open again when you reconnect." />
        ) : undefined
      }
    >
      {me.data !== undefined && !isAdmin ? (
        <Banner tone="info" testID="updates-readonly-note">
          Update settings require an administrator account.
        </Banner>
      ) : isAdmin ? (
        <UpdatesAdminView />
      ) : null}
    </Screen>
  );
}
