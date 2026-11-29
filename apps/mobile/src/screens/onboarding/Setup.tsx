import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { emailProblem, isValidEmail } from '@bookkeeprr/logic';
import { apiErrorMessage } from '@/api/error-message';
import { ActivityIndicator, Alert, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowRight,
  Check,
  CircleCheck,
  Download,
  HardDrive,
  Link2,
  RefreshCw,
  Rocket,
  X,
} from 'lucide-react-native';
import { Badge, Segmented, Toggle, typeColor, useKitPlatform } from '@/components/kit';
import { useOutlineColor } from '@/components/FieldBox';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient, ApiError } from '@/api/client';
import { useTestTorrentClient } from '@/api/hooks/useTorrentClient';
import {
  MeResponse,
  SuwayomiSettings,
  SuwayomiTestResult,
  TORRENT_CLIENT_NAME,
  TorrentClientConfig,
  type ContentType,
  type FirstRunPaths,
  type PathStatus,
} from '@/api/schemas';
import { checkFirstRunPaths, NativeAuthError, registerFirstAdmin } from '@/auth/native-sign-in';
import { knownDeviceStore } from '@/auth/known-device-store';
import { useOnboarding } from '@/state/onboardingStore';
import { clearSetupDraft, peekSetupDraft, saveSetupDraft } from '@/state/setupDraft';
import type { OnboardingStackParamList } from '@/navigation/types';
import { OfflineGate } from './Offline';
import { ErrorBox, Fine, H1, hostOf, IconTile, OnbScreen, Strength } from './ui';
import { useFinishSignIn } from './useFinishSignIn';
import {
  Actions,
  FieldSurface,
  OnbButton as Button,
  OnbTextField as TextField,
  useOnb,
} from './tabletUi';

const STEP_NAMES = ['Your account', 'Storage', 'Downloads', 'Review'];

/** Default per-type subfolders under the library folder (server content-type/paths.ts). */
const SUBFOLDERS: [ContentType, string, string][] = [
  ['manga', 'Manga', 'comics'],
  ['comic', 'Comics', 'comics'],
  ['novel', 'Light novels', 'books'],
  ['ebook', 'eBooks', 'books'],
  ['audio', 'Audiobooks', 'audiobooks'],
];

function Label({ children }: { children: ReactNode }) {
  const t = useTokens();
  return (
    <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>{children}</Text>
  );
}

function PlainInput({
  testID,
  value,
  onChangeText,
  mono,
  keyboardType,
  invalid,
  label,
  editable = true,
  returnKeyType,
  onSubmitEditing,
  inputRef,
}: {
  testID: string;
  value: string;
  onChangeText: (v: string) => void;
  mono?: boolean | undefined;
  keyboardType?: 'default' | 'number-pad' | 'url' | undefined;
  invalid?: boolean | undefined;
  label: string;
  editable?: boolean | undefined;
  /** Return key and its action: move to the next field, or act on this one. */
  returnKeyType?: 'next' | 'go' | undefined;
  onSubmitEditing?: (() => void) | undefined;
  inputRef?: Ref<TextInput> | undefined;
}) {
  const t = useTokens();
  const [focused, setFocused] = useState(false);
  const { m3 } = useOnb();
  const outline = useOutlineColor();
  return (
    <TextInput
      disableFullscreenUI
      ref={inputRef}
      testID={testID}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmitEditing}
      submitBehavior={onSubmitEditing ? 'submit' : undefined}
      accessibilityLabel={label}
      value={value}
      editable={editable}
      onChangeText={onChangeText}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType={keyboardType ?? 'default'}
      selectionColor={t.primary}
      style={{
        flex: 1,
        height: m3 ? 56 : 52,
        borderRadius: m3 ? 4 : 12,
        borderWidth: m3 && focused ? 2 : 1,
        borderColor: invalid ? t.err : focused ? t.primary : m3 ? outline : t.input,
        backgroundColor: t.sunken,
        paddingHorizontal: 16,
        color: editable ? t.text : t.textMuted,
        fontFamily: mono ? fonts.mono.regular : fonts.sans.regular,
        fontSize: mono ? 15 : 16,
      }}
    />
  );
}

function StatusPill({ status }: { status: PathStatus }) {
  if (status === 'writable') {
    return (
      <Badge tone="ok" icon={Check}>
        Writable
      </Badge>
    );
  }
  return <Badge tone="err">{status === 'missing' ? 'Missing' : 'Not writable'}</Badge>;
}

/** Elevated card section with a coloured border once connected. */
function ClientCard({
  ok,
  icon,
  title,
  optional,
  desc,
  right,
  children,
  testID,
}: {
  ok: boolean;
  icon: typeof Download;
  title: string;
  optional?: boolean | undefined;
  desc: string;
  right?: ReactNode | undefined;
  children?: ReactNode | undefined;
  testID: string;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: ok ? t.ok : t.border,
        backgroundColor: t.elevated,
        padding: 16,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <IconTile icon={icon} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}>
            {title}
            {optional ? (
              <Text style={{ fontFamily: fonts.sans.regular, color: t.textMuted }}>
                {' '}
                · optional
              </Text>
            ) : null}
          </Text>
          <Text style={[text.bodySm, { fontSize: 13.5, color: t.textMuted, marginTop: 2 }]}>
            {desc}
          </Text>
        </View>
        {right}
      </View>
      {children ? (
        <FieldSurface.Provider value={t.elevated}>
          <View style={{ marginTop: 16, gap: 14 }}>{children}</View>
        </FieldSurface.Provider>
      ) : null}
    </View>
  );
}

function TestRow({
  testID,
  busy,
  ok,
  okText,
  error,
  onTest,
}: {
  testID: string;
  busy: boolean;
  ok: boolean;
  okText: string;
  error: string | null;
  onTest: () => void;
}) {
  const t = useTokens();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Button
          testID={testID}
          label="Test"
          icon={RefreshCw}
          size="sm"
          variant="secondary"
          loading={busy}
          onPress={onTest}
        />
        {ok ? (
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <CircleCheck size={16} color={t.ok} />
            <Text
              testID={`${testID}-ok`}
              numberOfLines={1}
              style={[text.bodySm, { fontSize: 13.5, color: t.ok, flex: 1 }]}
            >
              {okText}
            </Text>
          </View>
        ) : null}
      </View>
      {error ? (
        <Text testID={`${testID}-error`} style={[text.bodySm, { fontSize: 13, color: t.err }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const STEP_SUBS = [
  'Admin email and password',
  'Where your files live',
  'qBittorrent and Suwayomi',
  'Check and launch',
];

/**
 * Tablet context pane: the four steps. Reached steps are tappable; the current
 * one is highlighted, finished ones show a check.
 */
function SetupSteps({
  step,
  reached,
  onPick,
  host,
}: {
  step: number;
  reached: number;
  onPick: (i: number) => void;
  host: string;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  return (
    <View testID="setup-steps">
      <Text style={[text.eyebrow, { marginBottom: 12, color: t.textMuted }]}>First-run setup</Text>
      {STEP_NAMES.map((name, i) => {
        const done = i < step;
        const cur = i === step;
        const locked = i > reached;
        return (
          <Pressable
            key={name}
            testID={`setup-step-${i + 1}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: locked, selected: cur }}
            disabled={locked}
            onPress={() => onPick(i)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 12,
              paddingVertical: 10,
              marginBottom: 4,
              borderRadius: android ? 999 : 12,
              backgroundColor: cur ? t.glassOn : pressed && !locked ? t.hover : 'transparent',
            })}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: cur ? t.primary : done ? t.ok : 'transparent',
                borderWidth: cur || done ? 0 : 2,
                borderColor: t.input,
              }}
            >
              {done ? (
                <Check size={16} color={t.statusFg} strokeWidth={3} />
              ) : (
                <Text
                  style={{
                    fontFamily: fonts.mono.medium,
                    fontSize: 13,
                    color: cur ? t.primaryFg : t.textMuted,
                  }}
                >
                  {i + 1}
                </Text>
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontFamily: cur ? fonts.sans.semibold : fonts.sans.medium,
                  fontSize: 15,
                  color: locked ? t.textMuted : t.text,
                }}
              >
                {name}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}
              >
                {STEP_SUBS[i]}
              </Text>
            </View>
          </Pressable>
        );
      })}
      <Text
        style={{ marginTop: 20, fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
      >
        {host}
      </Text>
    </View>
  );
}

function SetupWizard() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const t = useTokens();
  const { state: auth, signOut } = useAuth();
  const { serverUrl, certFingerprint } = useOnboarding();
  const finish = useFinishSignIn();
  const testTorrent = useTestTorrentClient();

  // Progress saved across an offline blip (OfflineGate remounts the wizard).
  const [draft] = useState(() => peekSetupDraft(serverUrl));
  const [step, setStep] = useState(draft?.step ?? 0);
  // Furthest step visited: the tablet step list only jumps to steps already reached.
  const [reached, setReached] = useState(draft?.step ?? 0);
  useEffect(() => setReached((r) => Math.max(r, step)), [step]);
  const { tablet, twoPane, m3 } = useOnb();
  // Account
  const [email, setEmail] = useState(draft?.email ?? '');
  // Judge the email once the field is left or submitted, not while typing.
  const [emailTouched, setEmailTouched] = useState(draft?.emailTouched ?? false);
  const [pw, setPw] = useState(draft?.pw ?? '');
  const [pw2, setPw2] = useState(draft?.pw2 ?? '');
  const [created, setCreated] = useState<string | null>(draft?.created ?? null);
  // Reopened as the signed-in admin of this server: the account step is done.
  const signedInHere =
    auth.status === 'authenticated' &&
    auth.creds.serverUrl.replace(/\/+$/, '') === serverUrl.replace(/\/+$/, '');
  const [resuming, setResuming] = useState(signedInHere && created === null);
  const [resumed, setResumed] = useState(draft?.resumed ?? false);
  const pwRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountErr, setAccountErr] = useState<{ msg: string; conflict: boolean } | null>(null);
  // Storage
  const [paths, setPaths] = useState<FirstRunPaths | null>(draft?.paths ?? null);
  const [media, setMedia] = useState(draft?.media ?? '');
  const [checkedPath, setCheckedPath] = useState<string | null>(draft?.checkedPath ?? null);
  const [checking, setChecking] = useState(false);
  const [storageErr, setStorageErr] = useState<string | null>(null);
  // The automatic first check ran and failed: wait for Retry instead of looping.
  const [pathsFailed, setPathsFailed] = useState(false);
  // Downloads
  // One torrent client is active at a time: qBittorrent or rTorrent.
  const [qKind, setQKind] = useState<'qbittorrent' | 'rtorrent'>(draft?.qKind ?? 'qbittorrent');
  const [rUrl, setRUrl] = useState(draft?.rUrl ?? 'http://rtorrent:8000/RPC2');
  const [rUser, setRUser] = useState(draft?.rUser ?? '');
  const [rPass, setRPass] = useState(draft?.rPass ?? '');
  const [tcBusy, setTcBusy] = useState(false);
  const [qHost, setQHost] = useState(draft?.qHost ?? 'qbittorrent');
  const [qPort, setQPort] = useState(draft?.qPort ?? '8080');
  const [qUser, setQUser] = useState(draft?.qUser ?? 'admin');
  const [qPass, setQPass] = useState(draft?.qPass ?? '');
  const [qbtOk, setQbtOk] = useState<string | null>(draft?.qbtOk ?? null);
  const [qbtErr, setQbtErr] = useState<string | null>(null);
  const qPortRef = useRef<TextInput>(null);
  const qUserRef = useRef<TextInput>(null);
  const qPassRef = useRef<TextInput>(null);
  const [suwaOn, setSuwaOn] = useState(draft?.suwaOn ?? false);
  const [suwaUrl, setSuwaUrl] = useState(draft?.suwaUrl ?? 'http://suwayomi:4567');
  const [suwaBusy, setSuwaBusy] = useState(false);
  const [suwaOk, setSuwaOk] = useState<string | null>(draft?.suwaOk ?? null);
  const [suwaErr, setSuwaErr] = useState<string | null>(null);
  // Launch
  const [launching, setLaunching] = useState(false);
  const [launchErr, setLaunchErr] = useState<string | null>(null);

  // Keep the draft current; `done` stops a late render re-saving it once
  // setup was launched or left.
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    saveSetupDraft(serverUrl, {
      step,
      email,
      emailTouched,
      pw,
      pw2,
      created,
      resumed,
      paths,
      media,
      checkedPath,
      qKind,
      rUrl,
      rUser,
      rPass,
      qHost,
      qPort,
      qUser,
      qPass,
      qbtOk,
      suwaOn,
      suwaUrl,
      suwaOk,
    });
  }, [
    serverUrl,
    step,
    email,
    emailTouched,
    pw,
    pw2,
    created,
    resumed,
    paths,
    media,
    checkedPath,
    qKind,
    rUrl,
    rUser,
    rPass,
    qHost,
    qPort,
    qUser,
    qPass,
    qbtOk,
    suwaOn,
    suwaUrl,
    suwaOk,
  ]);
  const forgetDraft = useCallback(() => {
    done.current = true;
    clearSetupDraft();
  }, []);

  const client = useMemo(
    () =>
      auth.status === 'authenticated'
        ? createApiClient(auth.creds, { onAuthFail: () => void signOut() })
        : null,
    [auth, signOut],
  );

  // Like the web wizard, an admin that already exists (created here earlier,
  // then the user backed out) skips the account step: registering again would
  // only 409. Checked once, when the wizard opens.
  const resumeChecked = useRef(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  useEffect(() => {
    if (resumeChecked.current) return;
    resumeChecked.current = true;
    if (!resuming || !client) {
      setResuming(false);
      return;
    }
    const url = serverUrl;
    // Like refreshProfile: send the known-device token we have, and keep one
    // the server hands out (an install that signed in before it had them).
    knownDeviceStore
      .get(url)
      .catch(() => null)
      .then((device) =>
        client.get(
          '/api/mobile/me',
          device !== null ? { headers: { 'X-Bookkeeprr-Device': device } } : undefined,
        ),
      )
      .then(async (raw) => {
        const me = MeResponse.safeParse(raw);
        if (me.success && me.data.knownDeviceToken) {
          await knownDeviceStore.save(url, me.data.knownDeviceToken).catch(() => undefined);
        }
        if (!alive.current || !me.success || me.data.role !== 'admin') return;
        setCreated(me.data.email ?? me.data.username);
        setResumed(true);
        setStep((s) => (s === 0 ? 1 : s));
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive.current) setResuming(false);
      });
  }, [resuming, client, serverUrl]);

  // Once the account exists, leaving the wizard needs a confirm.
  const leaving = useRef(false);
  const confirmLeave = useCallback(
    (leave: () => void) => {
      Alert.alert(
        'Leave setup?',
        "Your admin account is ready. You'll stay signed in and can pick up setup where you left off.",
        [
          { text: 'Keep setting up', style: 'cancel' },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () => {
              leaving.current = true;
              forgetDraft();
              leave();
            },
          },
        ],
      );
    },
    [forgetDraft],
  );

  const signedIn = auth.status === 'authenticated';

  // Hardware back walks the steps instead of leaving setup. The iOS
  // swipe-back is a native dismiss that beforeRemove can't stop, so it's only
  // on while back would leave anyway (first step, no account yet).
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: step === 0 && created === null });
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      // Leaving for good is never held back: Connected / Sign in replace this
      // screen, and a sign-out (a 401 mid-wizard) resets to onboarding. Signed
      // out, there is nothing left to walk back through or keep.
      const type = e.data.action.type;
      if (leaving.current || type === 'REPLACE' || type === 'RESET' || !signedIn) {
        forgetDraft();
        return;
      }
      if (step === 0) {
        if (created === null) {
          forgetDraft();
          return;
        }
        e.preventDefault();
        confirmLeave(() => navigation.dispatch(e.data.action));
        return;
      }
      e.preventDefault();
      setStep((s) => Math.max(0, s - 1));
    });
    return () => {
      unsubscribe();
      // Unmounted while the screen stays (e.g. OfflineGate): don't leave the
      // swipe-back off. The next run sets it again while the wizard shows.
      navigation.setOptions({ gestureEnabled: true });
    };
  }, [navigation, step, created, confirmLeave, signedIn, forgetDraft]);

  const loadPaths = useCallback(
    async (candidate?: string) => {
      setChecking(true);
      setStorageErr(null);
      try {
        const next = await checkFirstRunPaths(serverUrl, candidate, client);
        setPathsFailed(false);
        setPaths(next);
        setMedia((m) => (candidate === undefined ? next.mediaRoot.path : m));
        setCheckedPath(candidate ?? next.mediaRoot.path);
      } catch (e: unknown) {
        setStorageErr(e instanceof Error ? e.message : 'Could not check the folders.');
        if (candidate === undefined) setPathsFailed(true);
      } finally {
        setChecking(false);
      }
    },
    [serverUrl, client],
  );

  useEffect(() => {
    if (step === 1 && paths === null && !checking && !pathsFailed) void loadPaths();
  }, [step, paths, checking, pathsFailed, loadPaths]);

  const emailBad = emailTouched && email !== '' && !isValidEmail(email);
  const accountOk = created !== null || (isValidEmail(email) && pw.length >= 8 && pw === pw2);
  const mediaTrim = media.trim();
  const mediaChecked = paths?.mediaEnvSet === true || mediaTrim === checkedPath;
  const storageOk =
    paths !== null &&
    paths.configDir.status === 'writable' &&
    mediaChecked &&
    paths.mediaRoot.status === 'writable';
  const downloadsOk = qbtOk !== null || suwaOk !== null;

  const why =
    step === 0 && resuming
      ? ''
      : step === 0 && !accountOk
        ? 'Add your email and a matching password of 8+ characters.'
        : step === 1 && !storageOk
          ? paths !== null && !mediaChecked
            ? 'Check the library folder first.'
            : 'The library folder needs to be writable.'
          : step === 2 && !downloadsOk
            ? 'Connect at least one download client.'
            : '';
  const canNext =
    step === 0 ? accountOk && !resuming : step === 1 ? storageOk : step === 2 ? downloadsOk : true;

  // Two Returns in one tick both see the old state: guard with a ref.
  const registering = useRef(false);
  const createAccount = async () => {
    if (created !== null) {
      setStep(1);
      return;
    }
    if (registering.current) return;
    registering.current = true;
    setAccountBusy(true);
    setAccountErr(null);
    try {
      const creds = await registerFirstAdmin(serverUrl, email, pw, certFingerprint);
      await finish(creds, 'setup', email.trim(), { goNext: false });
      setCreated(email.trim());
      setPw('');
      setPw2('');
      setStep(1);
    } catch (e: unknown) {
      const conflict = e instanceof NativeAuthError && e.kind === 'conflict';
      setAccountErr({
        msg: conflict
          ? 'An admin account already exists on this server. Sign in with it instead.'
          : e instanceof Error
            ? e.message
            : 'Could not create the account.',
        conflict,
      });
    } finally {
      registering.current = false;
      setAccountBusy(false);
    }
  };

  const saveStorage = async () => {
    if (!paths || paths.mediaEnvSet || !client) {
      setStep(2);
      return;
    }
    try {
      await client.post('/api/first-run/media-root', { path: mediaTrim });
      setStep(2);
    } catch (e: unknown) {
      setStorageErr(
        e instanceof ApiError
          ? `bookkeeprr can't write to ${mediaTrim}. Check the volume mount and permissions.`
          : 'Could not save the library folder.',
      );
    }
  };

  const testTorrentClient = async () => {
    if (!client || tcBusy || testTorrent.isPending) return;
    const name = TORRENT_CLIENT_NAME[qKind];
    setQbtErr(null);
    setQbtOk(null);
    setTcBusy(true);
    try {
      const port = Number(qPort) || 8080;
      const r = await testTorrent.mutateAsync(
        qKind === 'qbittorrent'
          ? {
              kind: 'qbittorrent',
              host: qHost.trim(),
              port,
              username: qUser.trim(),
              password: qPass,
              useHttps: false,
            }
          : { kind: 'rtorrent', url: rUrl.trim(), username: rUser.trim(), password: rPass },
      );
      if (!r.ok) {
        setQbtErr(r.error ?? `Couldn't connect to ${name}.`);
        return;
      }
      // Save into the whole setting: keep whatever the other client already had.
      const current = TorrentClientConfig.safeParse(
        await client.get('/api/settings/torrent-client'),
      );
      const prev = current.success ? current.data : null;
      await client.put('/api/settings/torrent-client', {
        kind: qKind,
        qbittorrent:
          qKind === 'qbittorrent'
            ? {
                host: qHost.trim(),
                port,
                username: qUser.trim(),
                password: qPass,
                useHttps: false,
              }
            : (prev?.qbittorrent ?? {
                host: '',
                port: 8080,
                username: '',
                password: '',
                useHttps: false,
              }),
        rtorrent:
          qKind === 'rtorrent'
            ? { url: rUrl.trim(), username: rUser.trim(), password: rPass }
            : (prev?.rtorrent ?? { url: '', username: '', password: '' }),
        downloadDir: prev?.downloadDir ?? '',
        pathMappings: prev?.pathMappings ?? [],
      });
      setQbtOk(
        qKind === 'qbittorrent'
          ? `Connected · ${qHost.trim()}:${port}`
          : `Connected · ${hostOf(rUrl.trim())}`,
      );
    } catch (e: unknown) {
      setQbtErr(apiErrorMessage(e, `Couldn't connect to ${name}.`));
    } finally {
      setTcBusy(false);
    }
  };

  const testSuwayomi = async () => {
    if (!client || suwaBusy) return;
    setSuwaBusy(true);
    setSuwaErr(null);
    setSuwaOk(null);
    const baseUrl = suwaUrl.trim();
    try {
      let result: SuwayomiTestResult;
      try {
        result = SuwayomiTestResult.parse(
          await client.post('/api/settings/suwayomi/test', { baseUrl, authMode: 'none' }),
        );
      } catch (e: unknown) {
        const parsed = e instanceof ApiError ? SuwayomiTestResult.safeParse(e.body) : null;
        if (parsed?.success) result = parsed.data;
        else throw e;
      }
      if (!result.ok) {
        setSuwaErr(result.error ?? "Couldn't connect to Suwayomi.");
        return;
      }
      const current = SuwayomiSettings.safeParse(await client.get('/api/settings/suwayomi'));
      const prev = current.success ? current.data : null;
      await client.put('/api/settings/suwayomi', {
        enabled: true,
        baseUrl,
        authMode: 'none',
        username: '',
        password: '',
        preferredSources: prev?.preferredSources ?? [],
        maxEnqueuePerSeriesPerCycle: prev?.maxEnqueuePerSeriesPerCycle || 5,
        maxConcurrentDownloads: prev?.maxConcurrentDownloads || 3,
      });
      setSuwaOk(
        result.sourceCount !== undefined
          ? `Connected · ${result.sourceCount} sources`
          : 'Connected',
      );
    } catch (e: unknown) {
      setSuwaErr(e instanceof Error ? e.message : "Couldn't connect to Suwayomi.");
    } finally {
      setSuwaBusy(false);
    }
  };

  const launch = async () => {
    if (!client) return;
    setLaunching(true);
    setLaunchErr(null);
    try {
      await client.post('/api/first-run/complete', {});
      forgetDraft();
      navigation.replace('Connected');
    } catch (e: unknown) {
      setLaunchErr(
        e instanceof ApiError
          ? `Could not finish setup (HTTP ${e.status}). Try again.`
          : 'Could not finish setup. Try again.',
      );
      setLaunching(false);
    }
  };

  const next = () => {
    if (step === 0) void createAccount();
    else if (step === 1) void saveStorage();
    else if (step === 2) setStep(3);
  };

  const primary =
    step < 3 ? (
      <Button
        testID="btn-setup-continue"
        label="Continue"
        icon={ArrowRight}
        size="lg"
        disabled={!canNext}
        loading={step === 0 && accountBusy}
        onPress={next}
      />
    ) : (
      <Button
        testID="btn-setup-launch"
        label={launching ? 'Saving' : 'Launch bookkeeprr'}
        icon={Rocket}
        size="lg"
        loading={launching}
        onPress={() => {
          void launch();
        }}
      />
    );
  const whyText = why ? (
    <Text
      testID="setup-why"
      style={[text.bodySm, { textAlign: tablet && m3 ? 'right' : 'center', color: t.textMuted }]}
    >
      {why}
    </Text>
  ) : null;
  const goBack = () => {
    if (step > 0) setStep((s) => s - 1);
    else if (created !== null) confirmLeave(() => navigation.goBack());
    else navigation.goBack();
  };
  // Phone: the reason above a pinned button. Tablet: the actions right under the
  // last field (Android adds a Back text button), the reason beneath them.
  const footer = tablet ? (
    <View style={{ gap: 10 }}>
      <Actions between={m3}>
        {primary}
        {m3 ? (
          <Button testID="btn-setup-back" label="Back" variant="link" onPress={goBack} />
        ) : null}
      </Actions>
      {whyText}
    </View>
  ) : (
    <View style={{ gap: 8 }}>
      {whyText}
      {primary}
    </View>
  );

  const eyebrow = (
    <Text
      testID="setup-eyebrow"
      style={[text.eyebrow, { marginTop: 12, fontSize: 12, color: t.primary }]}
    >
      Setup · {step + 1} of 4 · {STEP_NAMES[step]}
    </Text>
  );

  const root = (media.trim() || paths?.mediaRoot.path || '').replace(/\/+$/, '');

  return (
    <OnbScreen
      testID={`screen-setup-${step + 1}`}
      onBack={goBack}
      step={step + 1}
      total={4}
      title={m3 ? STEP_NAMES[step] : undefined}
      footer={footer}
      wide
      asideTop
      aside={<SetupSteps step={step} reached={reached} onPick={setStep} host={hostOf(serverUrl)} />}
    >
      {twoPane ? null : eyebrow}
      {step === 0 ? (
        <>
          <H1 sub="This account runs the server: settings, users and downloads.">
            Create your admin account
          </H1>
          <View style={{ gap: 20 }}>
            {accountErr ? (
              <View style={{ gap: 6 }}>
                <ErrorBox testID="setup-account-error">{accountErr.msg}</ErrorBox>
                {accountErr.conflict ? (
                  <Button
                    testID="btn-setup-sign-in"
                    label="Sign in instead"
                    variant="link"
                    style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }}
                    onPress={() => {
                      forgetDraft();
                      navigation.replace('SignIn');
                    }}
                  />
                ) : null}
              </View>
            ) : null}
            {resuming ? (
              <ActivityIndicator testID="setup-account-resuming" color={t.primary} />
            ) : created !== null ? (
              <View
                testID="setup-account-done"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <CircleCheck size={18} color={t.ok} />
                <Text style={[text.body, { color: t.text }]}>
                  {resumed ? 'Signed in as' : 'Created'} {created}
                </Text>
              </View>
            ) : (
              <>
                <TextField
                  testID="input-setup-email"
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoComplete="username"
                  placeholder="you@example.com"
                  helper="You sign in with this."
                  error={emailBad ? emailProblem(email) : undefined}
                  onBlur={() => setEmailTouched(true)}
                  returnKeyType="next"
                  onSubmitEditing={() => {
                    setEmailTouched(true);
                    pwRef.current?.focus();
                  }}
                />
                <View
                  style={
                    twoPane
                      ? { flexDirection: 'row', gap: 20, alignItems: 'flex-start' }
                      : { gap: 20 }
                  }
                >
                  <View style={twoPane ? { flex: 1 } : undefined}>
                    <TextField
                      testID="input-setup-password"
                      label="Password"
                      value={pw}
                      onChangeText={setPw}
                      secureTextEntry
                      autoComplete="new-password"
                      inputRef={pwRef}
                      returnKeyType="next"
                      onSubmitEditing={() => confirmRef.current?.focus()}
                    />
                    <Strength pw={pw} />
                  </View>
                  <View style={twoPane ? { flex: 1 } : undefined}>
                    <TextField
                      testID="input-setup-confirm"
                      label="Confirm password"
                      value={pw2}
                      onChangeText={setPw2}
                      secureTextEntry
                      autoComplete="new-password"
                      error={pw2 && pw2 !== pw ? "Doesn't match yet." : undefined}
                      inputRef={confirmRef}
                      returnKeyType="next"
                      onSubmitEditing={() => {
                        if (accountOk) next();
                      }}
                    />
                  </View>
                </View>
              </>
            )}
          </View>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <H1 sub="Point bookkeeprr at the folder your library is mounted in. Each type gets its own subfolder.">
            Where your files live
          </H1>
          <View style={{ gap: 16 }}>
            {storageErr ? <ErrorBox testID="setup-storage-error">{storageErr}</ErrorBox> : null}
            {paths === null && pathsFailed && !checking ? (
              <Button
                testID="btn-setup-retry-paths"
                label="Retry"
                icon={RefreshCw}
                variant="secondary"
                style={{ alignSelf: 'flex-start' }}
                onPress={() => {
                  void loadPaths();
                }}
              />
            ) : paths === null ? (
              <ActivityIndicator color={t.primary} />
            ) : (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 14,
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: t.border,
                    backgroundColor: t.elevated,
                  }}
                >
                  <HardDrive size={20} color={t.textMuted} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}>
                      App data
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
                    >
                      {paths.configDir.path} · database and backups
                    </Text>
                  </View>
                  <StatusPill status={paths.configDir.status} />
                </View>
                <View style={{ gap: 8 }}>
                  <Label>Library folder</Label>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <PlainInput
                      testID="input-setup-media"
                      label="Library folder"
                      value={media}
                      mono
                      editable={!paths.mediaEnvSet}
                      invalid={mediaChecked && paths.mediaRoot.status !== 'writable'}
                      onChangeText={setMedia}
                      returnKeyType="go"
                      onSubmitEditing={() => {
                        // Check an edited folder; Continue once it's good.
                        // Mid-check, wait: the result decides which.
                        if (checking) return;
                        if (mediaTrim && !mediaChecked) {
                          void loadPaths(mediaTrim);
                        } else if (storageOk) {
                          Keyboard.dismiss();
                          next();
                        }
                      }}
                    />
                    {!paths.mediaEnvSet ? (
                      <Button
                        testID="btn-setup-check"
                        label="Check"
                        icon={RefreshCw}
                        size="lg"
                        variant="secondary"
                        loading={checking}
                        disabled={!mediaTrim}
                        onPress={() => {
                          void loadPaths(mediaTrim);
                        }}
                      />
                    ) : null}
                  </View>
                  {mediaChecked && paths.mediaRoot.status !== 'writable' ? (
                    <Text style={[text.bodySm, { fontSize: 13, color: t.err }]}>
                      {paths.mediaRoot.status === 'missing'
                        ? `${mediaTrim} doesn't exist. Check the volume mount, then check again.`
                        : `bookkeeprr can't write to ${mediaTrim}. Check the volume mount and permissions.`}
                    </Text>
                  ) : (
                    <Text style={[text.bodySm, { fontSize: 13, color: t.textMuted }]}>
                      {paths.mediaEnvSet
                        ? 'Set by BOOKKEEPRR_MEDIA_ROOT on the server.'
                        : 'Usually the folder you mounted into the container.'}
                    </Text>
                  )}
                </View>
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: t.border,
                    backgroundColor: t.elevated,
                    overflow: 'hidden',
                  }}
                >
                  {SUBFOLDERS.map(([ty, label, sub], i) => (
                    <View
                      key={ty}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        minHeight: 52,
                        paddingHorizontal: 14,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: t.border,
                      }}
                    >
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 3,
                          backgroundColor: typeColor(t, ty),
                        }}
                      />
                      <Text
                        style={{
                          width: 92,
                          fontSize: 14,
                          fontFamily: fonts.sans.regular,
                          color: t.text,
                        }}
                      >
                        {label}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          fontFamily: fonts.mono.regular,
                          fontSize: 12.5,
                          color: t.textMuted,
                        }}
                      >
                        {root}/{sub}
                      </Text>
                      {checking ? (
                        <ActivityIndicator size="small" color={t.textMuted} />
                      ) : mediaChecked && paths.mediaRoot.status === 'writable' ? (
                        <CircleCheck size={16} color={t.ok} accessibilityLabel="Writable" />
                      ) : (
                        <X size={16} color={t.err} accessibilityLabel="Not writable" />
                      )}
                    </View>
                  ))}
                </View>
              </>
            )}
          </View>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <H1 sub="You need at least one. Add the other any time in Settings.">
            Connect a download client
          </H1>
          <View style={{ gap: 16 }}>
            <ClientCard
              testID="setup-qbt"
              ok={qbtOk !== null}
              icon={Download}
              title="Torrent client"
              desc="qBittorrent or rTorrent, for volumes, issues, books and audiobooks from your indexers."
            >
              <Segmented
                label="Torrent client"
                testID="setup-client-kind"
                value={qKind}
                onChange={(k) => {
                  setQKind(k);
                  setQbtOk(null);
                  setQbtErr(null);
                }}
                options={[
                  {
                    value: 'qbittorrent',
                    label: 'qBittorrent',
                    testID: 'setup-client-qbittorrent',
                  },
                  { value: 'rtorrent', label: 'rTorrent', testID: 'setup-client-rtorrent' },
                ]}
              />
              {qKind === 'qbittorrent' ? (
                <>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1, gap: 8 }}>
                      <Label>Host</Label>
                      <View style={{ flexDirection: 'row' }}>
                        <PlainInput
                          testID="input-qbt-host"
                          label="Host"
                          mono
                          value={qHost}
                          onChangeText={setQHost}
                          returnKeyType="next"
                          onSubmitEditing={() => qPortRef.current?.focus()}
                        />
                      </View>
                    </View>
                    <View style={{ width: 96, gap: 8 }}>
                      <Label>Port</Label>
                      <View style={{ flexDirection: 'row' }}>
                        <PlainInput
                          testID="input-qbt-port"
                          label="Port"
                          mono
                          keyboardType="number-pad"
                          value={qPort}
                          onChangeText={(v) => setQPort(v.replace(/\D/g, '').slice(0, 5))}
                          inputRef={qPortRef}
                          returnKeyType="next"
                          onSubmitEditing={() => qUserRef.current?.focus()}
                        />
                      </View>
                    </View>
                  </View>
                  <View style={{ gap: 8 }}>
                    <Label>Username</Label>
                    <View style={{ flexDirection: 'row' }}>
                      <PlainInput
                        testID="input-qbt-user"
                        label="Username"
                        value={qUser}
                        onChangeText={setQUser}
                        inputRef={qUserRef}
                        returnKeyType="next"
                        onSubmitEditing={() => qPassRef.current?.focus()}
                      />
                    </View>
                  </View>
                  <TextField
                    testID="input-qbt-password"
                    label="Password"
                    value={qPass}
                    onChangeText={setQPass}
                    secureTextEntry
                    autoComplete="off"
                    inputRef={qPassRef}
                    returnKeyType="go"
                    onSubmitEditing={() => {
                      Keyboard.dismiss();
                      void testTorrentClient();
                    }}
                  />
                </>
              ) : (
                <>
                  <View style={{ gap: 8 }}>
                    <Label>XML-RPC URL</Label>
                    <View style={{ flexDirection: 'row' }}>
                      <PlainInput
                        testID="input-rt-url"
                        label="XML-RPC URL"
                        mono
                        keyboardType="url"
                        value={rUrl}
                        onChangeText={setRUrl}
                        returnKeyType="next"
                      />
                    </View>
                  </View>
                  <View style={{ gap: 8 }}>
                    <Label>Username</Label>
                    <View style={{ flexDirection: 'row' }}>
                      <PlainInput
                        testID="input-rt-user"
                        label="Username"
                        value={rUser}
                        onChangeText={setRUser}
                        returnKeyType="next"
                      />
                    </View>
                  </View>
                  <TextField
                    testID="input-rt-password"
                    label="Password"
                    value={rPass}
                    onChangeText={setRPass}
                    secureTextEntry
                    autoComplete="off"
                    returnKeyType="go"
                    onSubmitEditing={() => {
                      Keyboard.dismiss();
                      void testTorrentClient();
                    }}
                  />
                </>
              )}
              <TestRow
                testID="btn-qbt-test"
                busy={tcBusy || testTorrent.isPending}
                ok={qbtOk !== null}
                okText={qbtOk ?? ''}
                error={qbtErr}
                onTest={() => {
                  void testTorrentClient();
                }}
              />
            </ClientCard>
            <ClientCard
              testID="setup-suwayomi"
              ok={suwaOk !== null}
              icon={Link2}
              title="Suwayomi"
              optional
              desc="Manga and comic chapters from online sources as they come out."
              right={
                <Toggle
                  testID="toggle-suwayomi"
                  accessibilityLabel="Use Suwayomi"
                  on={suwaOn}
                  onChange={(v) => {
                    setSuwaOn(v);
                    if (!v) setSuwaOk(null);
                  }}
                />
              }
            >
              {suwaOn ? (
                <>
                  <View style={{ gap: 8 }}>
                    <Label>Server URL</Label>
                    <View style={{ flexDirection: 'row' }}>
                      <PlainInput
                        testID="input-suwayomi-url"
                        label="Server URL"
                        mono
                        keyboardType="url"
                        value={suwaUrl}
                        onChangeText={setSuwaUrl}
                        returnKeyType="go"
                        onSubmitEditing={() => {
                          Keyboard.dismiss();
                          void testSuwayomi();
                        }}
                      />
                    </View>
                  </View>
                  <TestRow
                    testID="btn-suwayomi-test"
                    busy={suwaBusy}
                    ok={suwaOk !== null}
                    okText={suwaOk ?? ''}
                    error={suwaErr}
                    onTest={() => {
                      void testSuwayomi();
                    }}
                  />
                </>
              ) : null}
            </ClientCard>
          </View>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <H1 sub="All of it can be changed later in Settings.">Ready to launch</H1>
          {launchErr ? (
            <View style={{ marginBottom: 16 }}>
              <ErrorBox testID="setup-launch-error">{launchErr}</ErrorBox>
            </View>
          ) : null}
          <View
            testID="setup-review"
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated,
              overflow: 'hidden',
            }}
          >
            {(
              [
                ['Admin account', created ?? email, 0, true],
                ['Server', hostOf(serverUrl), -1, true],
                ['Library folder', `${root} · 5 types`, 1, true],
                [
                  'Torrent client',
                  qbtOk
                    ? `${TORRENT_CLIENT_NAME[qKind]} · ${qKind === 'qbittorrent' ? `${qHost}:${qPort}` : hostOf(rUrl)}`
                    : 'Not set up',
                  2,
                  qbtOk !== null,
                ],
                [
                  'Suwayomi',
                  suwaOk ? hostOf(suwaUrl) : 'Not set up · optional',
                  2,
                  suwaOk !== null,
                ],
              ] as [string, string, number, boolean][]
            ).map(([k, v, s, ok], i) => (
              <View
                key={k}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  minHeight: 60,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: t.border,
                }}
              >
                {ok ? (
                  <CircleCheck size={18} color={t.ok} />
                ) : (
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                      borderWidth: 2,
                      borderColor: t.input,
                    }}
                  />
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}>
                    {k}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
                  >
                    {v}
                  </Text>
                </View>
                {s > 0 ? (
                  <Pressable
                    testID={`setup-edit-${s}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${k}`}
                    onPress={() => setStep(s)}
                    style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
                  >
                    <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
                      Edit
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
          <View style={{ marginTop: 16 }}>
            <Fine>
              You can invite the rest of your household from Settings once you&apos;re in.
            </Fine>
          </View>
        </>
      ) : null}
    </OnbScreen>
  );
}

export default function Setup() {
  const navigation = useNavigation();
  return (
    <OfflineGate onBack={() => navigation.goBack()}>
      <SetupWizard />
    </OfflineGate>
  );
}
