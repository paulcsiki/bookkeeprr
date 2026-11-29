import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  Card,
  Field,
  Lead,
  SaveBar,
  SecretField,
  TestButton,
  TextField,
  Toggle,
  toast,
  TypeChips,
  useDirty,
  useKitPlatform,
  type TestStatus,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import {
  useAudiobookshelf,
  useAudiobookshelfLibraries,
  useCalibre,
  useSaveAudiobookshelf,
  useSaveCalibre,
  useTestAudiobookshelf,
  useTestCalibre,
} from '@/api/hooks';
import { INTEGRATIONS_SECRET_SENTINEL, type SyncTestResult } from '@/api/schemas';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { toKitSet, toServerList, type ServerType } from '@/features/settings/library/typeMap';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

interface Draft {
  absOn: boolean;
  absUrl: string;
  absToken: string; // a NEW token; '' keeps the stored one
  absLib: string;
  absTypes: ServerType[];
  calOn: boolean;
  calUrl: string;
  calUser: string;
  calPass: string; // a NEW password; '' keeps the stored one
  calLib: string;
  calTypes: ServerType[];
}

const EMPTY: Draft = {
  absOn: false,
  absUrl: '',
  absToken: '',
  absLib: '',
  absTypes: ['audiobook'],
  calOn: false,
  calUrl: '',
  calUser: '',
  calPass: '',
  calLib: '',
  calTypes: ['ebook'],
};

export default function LibrarySync() {
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const absQ = useAudiobookshelf();
  const calQ = useCalibre();
  const saveAbs = useSaveAudiobookshelf();
  const saveCal = useSaveCalibre();
  const testAbs = useTestAudiobookshelf();
  const testCal = useTestCalibre();
  const abs = absQ.data;
  const cal = calQ.data;
  const libs = useAudiobookshelfLibraries({ enabled: abs?.configured ?? false });

  const saved: Draft | null =
    abs && cal
      ? {
          absOn: abs.enabled,
          absUrl: abs.baseUrl ?? '',
          absToken: '',
          absLib: abs.libraryId ?? '',
          absTypes: [...abs.contentTypes],
          calOn: cal.enabled,
          calUrl: cal.baseUrl ?? '',
          calUser: cal.username ?? '',
          calPass: '',
          calLib: cal.libraryId,
          calTypes: [...cal.contentTypes],
        }
      : null;
  const form = useDirty<Draft>(saved ?? EMPTY);
  const { dirty, rebase } = form;
  const seedKey = saved ? JSON.stringify(saved) : '';
  useEffect(() => {
    if (saved && !dirty) rebase(saved);
    // Re-seed from the server only while the form is clean.
  }, [seedKey]);
  const d = form.v;

  const [absTest, setAbsTest] = useState<{ status: TestStatus; error?: string }>({
    status: 'idle',
  });
  const [calTest, setCalTest] = useState<{ status: TestStatus; error?: string }>({
    status: 'idle',
  });

  const runTest = (
    mutate: () => Promise<SyncTestResult>,
    set: (s: { status: TestStatus; error?: string }) => void,
    fallback: string,
  ) =>
    gate(async () => {
      set({ status: 'busy' });
      try {
        const r = await mutate();
        set(r.ok ? { status: 'ok' } : { status: 'fail', error: r.error ?? fallback });
      } catch (e) {
        set({ status: 'fail', error: apiErrorMessage(e, fallback) });
      }
    });

  const onSave = gate(async () => {
    if (!saved) return;
    const absChanged = (['absOn', 'absUrl', 'absToken', 'absLib', 'absTypes'] as const).some(
      (k) => JSON.stringify(d[k]) !== JSON.stringify(saved[k]),
    );
    const calChanged = (
      ['calOn', 'calUrl', 'calUser', 'calPass', 'calLib', 'calTypes'] as const
    ).some((k) => JSON.stringify(d[k]) !== JSON.stringify(saved[k]));
    try {
      if (absChanged) {
        await saveAbs.mutateAsync({
          baseUrl: d.absUrl.trim() === '' ? null : d.absUrl.trim(),
          // Blank keeps the stored token; a new value replaces it.
          apiToken: d.absToken,
          libraryId: d.absLib === '' ? null : d.absLib,
          contentTypes: d.absTypes,
          enabled: d.absOn,
        });
      }
      if (calChanged) {
        await saveCal.mutateAsync({
          baseUrl: d.calUrl.trim() === '' ? null : d.calUrl.trim(),
          username: d.calUser.trim() === '' ? null : d.calUser.trim(),
          password: d.calPass,
          libraryId: d.calLib.trim(),
          contentTypes: d.calTypes,
          enabled: d.calOn,
        });
      }
      form.commit();
      setAbsTest({ status: 'idle' });
      setCalTest({ status: 'idle' });
      toast({ message: 'Library sync saved', tone: 'ok' });
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't save library sync."), tone: 'err' });
    }
  });

  const absStored = abs?.apiToken === INTEGRATIONS_SECRET_SENTINEL;
  const calStored = cal?.password === INTEGRATIONS_SECRET_SENTINEL;
  const libraries = libs.data?.libraries ?? [];

  return (
    <LibraryPage
      title="Library sync"
      testID="screen-library-sync"
      readonlyTestID="library-sync-readonly-note"
      offlineMessage="Library sync loads again when you reconnect."
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={online ? null : 'Reconnect to save'}
            saving={saveAbs.isPending || saveCal.isPending}
            onDiscard={form.discard}
            onSave={() => void onSave()}
          />
        ) : undefined
      }
    >
      <Lead>
        After an import, tell your reading apps to rescan so new books show up straight away.
      </Lead>
      <SettingsQueryState
        testID="library-sync"
        online={online}
        isLoading={absQ.isLoading || calQ.isLoading}
        isError={absQ.isError || calQ.isError}
        hasData={saved !== null}
        onRetry={() => {
          void absQ.refetch();
          void calQ.refetch();
        }}
        errorTitle="Couldn't load library sync"
        skeletonHeight={260}
      >
        <View style={{ gap: 20, marginTop: 20 }}>
          <Card
            title="Audiobookshelf"
            desc={
              d.absOn
                ? abs?.configured
                  ? 'Connected'
                  : 'Add the server URL and API token, then save.'
                : 'Off. Turn it on to rescan Audiobookshelf after imports.'
            }
            testID="abs-card"
            action={
              <Toggle
                testID="abs-enabled"
                accessibilityLabel="Enable Audiobookshelf"
                on={d.absOn}
                onChange={(absOn) => form.set({ absOn })}
              />
            }
          >
            {d.absOn ? (
              <>
                <TextField
                  testID="abs-baseurl"
                  label="Server URL"
                  mono
                  value={d.absUrl}
                  onChangeText={(absUrl) => form.set({ absUrl })}
                  placeholder="http://audiobookshelf.local:13378"
                  keyboardType="url"
                />
                <SecretField
                  testID="abs-token"
                  label="API token"
                  stored={absStored}
                  value={d.absToken}
                  onChangeText={(absToken) => form.set({ absToken })}
                  hint="In Audiobookshelf: Settings, Users, your user, API token."
                />
                {abs?.configured ? (
                  <Field
                    label="Library"
                    hint={
                      libs.isLoading
                        ? 'Loading libraries...'
                        : libraries.length === 0
                          ? 'No libraries found.'
                          : `${libraries.length} ${libraries.length === 1 ? 'library' : 'libraries'} found`
                    }
                  >
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {libraries.map((lib) => (
                        <ChoicePill
                          key={lib.id}
                          testID={`abs-library-${lib.id}`}
                          label={lib.name}
                          on={d.absLib === lib.id}
                          onPress={() => form.set({ absLib: lib.id })}
                        />
                      ))}
                    </View>
                  </Field>
                ) : (
                  <TextField
                    testID="abs-library"
                    label="Library ID"
                    mono
                    value={d.absLib}
                    onChangeText={(absLib) => form.set({ absLib })}
                    helper="Pick from a list once the server is connected."
                  />
                )}
                <TypeChips
                  testID="abs-ct"
                  label="Rescan after importing"
                  value={toKitSet(d.absTypes)}
                  onChange={(v) => form.set({ absTypes: toServerList(v) })}
                />
                <View style={{ gap: 6 }}>
                  <TestButton
                    testID="abs-test"
                    label="Send test scan"
                    status={absTest.status}
                    disabled={dirty || !abs?.configured}
                    okMessage="Scan triggered"
                    failMessage={absTest.error ?? 'The test scan failed.'}
                    onPress={() =>
                      void runTest(
                        () => testAbs.mutateAsync(),
                        setAbsTest,
                        'The test scan failed.',
                      )()
                    }
                  />
                  {dirty ? <TestHint /> : null}
                </View>
              </>
            ) : null}
          </Card>

          <Card
            title="Calibre Content Server"
            desc={
              d.calOn
                ? cal?.configured
                  ? 'Connected'
                  : 'Add the server URL, then save.'
                : 'Off. Turn it on to refresh Calibre after imports.'
            }
            testID="cal-card"
            action={
              <Toggle
                testID="cal-enabled"
                accessibilityLabel="Enable Calibre"
                on={d.calOn}
                onChange={(calOn) => form.set({ calOn })}
              />
            }
          >
            {d.calOn ? (
              <>
                <TextField
                  testID="cal-baseurl"
                  label="Server URL"
                  mono
                  value={d.calUrl}
                  onChangeText={(calUrl) => form.set({ calUrl })}
                  placeholder="http://calibre.local:8080"
                  keyboardType="url"
                />
                <TextField
                  testID="cal-username"
                  label="Username"
                  value={d.calUser}
                  onChangeText={(calUser) => form.set({ calUser })}
                  helper="Leave empty if Calibre has no login."
                />
                <SecretField
                  kind="password"
                  testID="cal-password"
                  label="Password"
                  stored={calStored}
                  value={d.calPass}
                  onChangeText={(calPass) => form.set({ calPass })}
                />
                <TextField
                  testID="cal-library"
                  label="Library ID"
                  mono
                  value={d.calLib}
                  onChangeText={(calLib) => form.set({ calLib })}
                  helper="The name of the Calibre library to refresh."
                />
                <TypeChips
                  testID="cal-ct"
                  label="Refresh after importing"
                  value={toKitSet(d.calTypes)}
                  onChange={(v) => form.set({ calTypes: toServerList(v) })}
                />
                <View style={{ gap: 6 }}>
                  <TestButton
                    testID="cal-test"
                    label="Send test refresh"
                    status={calTest.status}
                    disabled={dirty || !cal?.configured}
                    okMessage="Refresh triggered"
                    failMessage={calTest.error ?? 'The test refresh failed.'}
                    onPress={() =>
                      void runTest(
                        () => testCal.mutateAsync(),
                        setCalTest,
                        'The test refresh failed.',
                      )()
                    }
                  />
                  {dirty ? <TestHint /> : null}
                </View>
              </>
            ) : null}
          </Card>
        </View>
      </SettingsQueryState>
    </LibraryPage>
  );
}

function TestHint() {
  const t = useTokens();
  return (
    <Text style={[text.rowSub, { color: t.textMuted }]}>
      The test uses the saved settings. Save your changes first.
    </Text>
  );
}

function ChoicePill({
  label,
  on,
  onPress,
  testID,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: on, selected: on }}
      onPress={onPress}
      style={{
        height: 36,
        justifyContent: 'center',
        paddingHorizontal: 14,
        borderRadius: android ? 8 : 999,
        borderWidth: 1,
        borderColor: on ? t.primary : t.border,
        backgroundColor: on ? t.primary : t.elevated,
      }}
    >
      <Text
        style={{
          fontFamily: fonts.sans.medium,
          fontSize: 13.5,
          color: on ? t.primaryFg : t.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
