import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Camera, type CameraApi } from 'react-native-camera-kit';
import {
  Camera as CameraIcon,
  Globe,
  ShieldAlert,
  Smartphone,
  Tablet as TabletIcon,
  X,
} from 'lucide-react-native';
import { Banner, Sheet, SheetHeader, useDeviceNoun } from '@/components/kit';
import { useTheme } from '@/theme/ThemeProvider';
import { tokens as TOKEN_MAP } from '@/theme/tokens';
import { fonts, text } from '@/theme/typography';
import { useOnboarding } from '@/state/onboardingStore';
import { parsePairLink } from '@/auth/deep-link';
import { pairFromLink, PairError, type PairFailureKind } from '@/auth/pair';
import { requestCameraPermission, type CameraPermission } from '@/lib/camera-permission';
import type { OnboardingStackParamList } from '@/navigation/types';
import { GUTTER, hostOf, IconTile, OnbScreen } from './ui';
import { useFinishSignIn } from './useFinishSignIn';
import { Actions, OnbButton as Button, useOnb } from './tabletUi';
import { FoldSplit, TabletopSplit } from '@/responsive/FoldSplit';
import { useFoldPosture } from '@/responsive/useFoldPosture';

type Failure = { kind: PairFailureKind; message: string };

// Failures where the server already consumed the code: 'expired' (401 from the
// exchange) and 'unknown' (the exchange deletes the row before issuing
// tokens, so any later failure leaves it spent). Re-submitting such a code
// can never succeed. 'unreachable' and 'tls' fail at the handshake, before
// the code is sent, so the same code is still good to retry.
function burnsCode(kind: PairFailureKind): boolean {
  return kind === 'expired' || kind === 'unknown';
}

// How long after the camera mounts to run the iOS authorization check. Real
// usage: iOS only prompts for camera access once, ever - by the time a user
// re-enters this screen after an earlier "Don't Allow", the OS has already
// made its decision and camera-kit's status check resolves immediately, no
// UI settling needed. This just gives the native view a moment to attach
// before the ref is used.
const IOS_AUTH_CHECK_DELAY_MS = 400;

export default function Scanner() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  // The camera view is always dark (mock: bg-black text-white), whatever the
  // app mode: use this accent's dark tokens for its chrome.
  const { accent } = useTheme();
  const t = TOKEN_MAP[accent].dark;
  const insets = useSafeAreaInsets();
  const { setServerUrl, certFingerprint, serverUrl: pairingUrl } = useOnboarding();
  const finish = useFinishSignIn();
  const [help, setHelp] = useState(false);
  const [permission, setPermission] = useState<CameraPermission | 'pending'>('pending');
  // iOS-only: true once camera-kit's own authorization check reports an
  // explicit denial. Kept separate from `permission` (which stays 'granted'
  // on iOS forever - see camera-permission.ts) so the camera stays mounted
  // underneath the notice and its ref keeps working for the recovery check.
  const [iosAuthDenied, setIosAuthDenied] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const { tablet, twoPane, m3, splitAtFold } = useOnb();
  // Half-folded foldable (hinge across the screen): camera above the fold, steps below.
  const fold = useFoldPosture();
  const tabletop = fold.tabletop;
  const device = useDeviceNoun();

  // The pairing code is single-use: onReadCode fires continuously while it's
  // in frame, and "Try again" can be tapped more than once. pair() ITSELF is
  // the single choke point that checks and sets this ref, synchronously and
  // before its first await, so whichever caller gets there first is the only
  // one that proceeds. Released on failure so the user can scan or retry a
  // freshly generated code.
  const handledRef = useRef(false);
  // Remembers the last decoded payload so "Try again" can retry the same code
  // after the user trusts a certificate, without asking them to re-aim.
  const lastScanRef = useRef<{ serverUrl: string; code: string } | null>(null);
  // Codes the server has already consumed. camera-kit re-fires onReadCode
  // every couple of seconds while a QR stays in frame, so without this a
  // spent code left in view would be re-redeemed (handshake + exchange) on
  // every fire, flickering the error until the phone moved.
  const burnedCodesRef = useRef<Set<string>>(new Set());
  // Mirrors `failure` for onReadCode, which must not re-create on every
  // failure change (camera-kit holds the callback natively).
  const failureRef = useRef<Failure | null>(null);
  // Guards setState calls that would otherwise land after the user has
  // navigated away mid-pair (e.g. tapping Back while a request is in flight).
  const isMountedRef = useRef(true);
  // Imperative handle onto camera-kit's native view. Its request API
  // (`requestDeviceCameraAuthorization`) is not usable here (see
  // camera-permission.ts), but the status check is - it is the only way this
  // package exposes `checkDeviceCameraAuthorizationStatus` to app code.
  const cameraRef = useRef<CameraApi>(null);

  useEffect(() => {
    let cancelled = false;
    requestCameraPermission()
      .then((p) => {
        if (!cancelled) setPermission(p);
      })
      .catch(() => {
        if (!cancelled) setPermission('denied');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Android-driven denial only: PermissionsAndroid genuinely blocks the
  // camera, so there is nothing to mount and no ref to keep alive. iOS's
  // denial (`iosAuthDenied`, rendered as an overlay below) is deliberately
  // not folded into this - it must leave the camera mounted so the ref stays
  // usable for the AppState-triggered recovery check.
  const permissionDenied = permission === 'denied' || permission === 'blocked';

  const checkIosAuthorization = useCallback(async (): Promise<void> => {
    if (Platform.OS !== 'ios') return;
    try {
      const status = await cameraRef.current?.checkDeviceCameraAuthorizationStatus();
      if (!isMountedRef.current) return;
      // The native side resolves true (authorized), false (denied), or -1
      // (not yet decided - the first-run system prompt is pending or still
      // up). Only an explicit `false` means "the user said no". A missing
      // ref (camera not mounted yet) or a throwing call must not lock the
      // user out of a working camera, so both simply leave state untouched -
      // the same "assume granted" degradation as the `-1` case.
      if (status === false) setIosAuthDenied(true);
      else if (status === true) setIosAuthDenied(false);
    } catch {
      // Same "assume granted" degradation as above.
    }
  }, []);

  // Check shortly after the camera mounts - catches a denial the OS already
  // decided in an earlier session (the actual dead-end this fix targets).
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    if (permission === 'pending' || permissionDenied) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) void checkIosAuthorization();
    }, IOS_AUTH_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [permission, permissionDenied, checkIosAuthorization]);

  // Check again whenever the app returns to the foreground - catches the
  // user granting access in Settings and coming back.
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const sub = AppState.addEventListener('change', (status) => {
      if (status === 'active') void checkIosAuthorization();
    });
    return () => sub.remove();
  }, [checkIosAuthorization]);

  const pair = useCallback(
    async (serverUrl: string, code: string): Promise<void> => {
      // Check-then-set, both synchronous and before any await: a second call
      // that lands while this one is still in flight (a double-tap of "Try
      // again", or onReadCode firing again for a code still in frame) finds
      // the ref already true and returns immediately, so the single-use code
      // is never redeemed twice.
      if (handledRef.current) return;
      if (burnedCodesRef.current.has(code)) return;
      handledRef.current = true;
      setBusy(true);
      failureRef.current = null;
      setFailure(null);
      try {
        setServerUrl(serverUrl);
        const creds = await pairFromLink(serverUrl, code, certFingerprint);
        // Stores the credentials, remembers the server, shows Connected.
        await finish(creds, 'qr', null);
      } catch (e: unknown) {
        handledRef.current = false; // allow a rescan
        // A non-PairError (e.g. signIn throwing) happens after the exchange
        // succeeded, so the code is spent there too.
        const next: Failure =
          e instanceof PairError
            ? { kind: e.kind, message: e.message }
            : {
                kind: 'unknown',
                message: 'Sign-in failed. Refresh the QR code on your server and scan again.',
              };
        if (burnsCode(next.kind)) burnedCodesRef.current.add(code);
        failureRef.current = next;
        if (isMountedRef.current) setFailure(next);
      } finally {
        if (isMountedRef.current) setBusy(false);
      }
    },
    [certFingerprint, finish, setServerUrl],
  );

  const onReadCode = useCallback(
    (event: { nativeEvent: { codeStringValue: string } }): void => {
      const parsed = parsePairLink(event.nativeEvent.codeStringValue);
      // Not our QR - stay silent and keep scanning rather than nagging about
      // every unrelated code that wanders into frame.
      if (!parsed.ok) return;
      // A spent code can never succeed; wait for the refreshed QR.
      if (burnedCodesRef.current.has(parsed.code)) return;
      // While an error is showing, the same (unspent) code still in frame is
      // not retried automatically: that would loop the failing handshake
      // every couple of seconds. "Try again" retries it on purpose; a
      // different code (a refreshed QR) proceeds straight away.
      if (failureRef.current !== null && lastScanRef.current?.code === parsed.code) return;
      lastScanRef.current = { serverUrl: parsed.serverUrl, code: parsed.code };
      void pair(parsed.serverUrl, parsed.code);
    },
    [pair],
  );

  const retry = useCallback((): void => {
    const last = lastScanRef.current;
    failureRef.current = null;
    setFailure(null);
    if (last === null) return;
    // A spent code cannot be retried: dismissing the error just resumes
    // scanning for the refreshed QR.
    if (burnedCodesRef.current.has(last.code)) return;
    void pair(last.serverUrl, last.code);
  }, [pair]);

  const codeSpent = failure !== null && burnsCode(failure.kind);
  const enterAddress = () => navigation.navigate('ServerUrl');

  // Camera off (Android permission denied / blocked): no camera to show.
  if (permissionDenied) {
    return <CameraDenied onBack={() => navigation.goBack()} onManual={enterAddress} />;
  }

  const roundBtn = {
    height: 44,
    borderRadius: 22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: t.glass,
    borderWidth: 1,
    borderColor: t.glassBorder,
  };
  const corner = busy ? t.ok : t.text;
  const CORNERS = [
    { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 24 },
    { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 24 },
    { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 24 },
    { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 24 },
  ];

  const frame = (
    <View
      testID="scanner-frame"
      style={{
        width: '100%',
        maxWidth: tablet ? (splitAtFold ? (twoPane ? 320 : 240) : 360) : 280,
        aspectRatio: 1,
      }}
      pointerEvents="none"
    >
      {CORNERS.map((c, i) => (
        <View
          key={i}
          style={[{ position: 'absolute', width: 56, height: 56, borderColor: corner }, c]}
        />
      ))}
      {busy ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ActivityIndicator size="large" color={t.ok} />
        </View>
      ) : null}
    </View>
  );
  const align = tablet && twoPane && !tabletop ? 'left' : 'center';

  const titleBlock = (
    <>
      <Text
        accessibilityRole="header"
        style={{
          marginTop: tablet ? 0 : 32,
          textAlign: align,
          fontFamily: fonts.display.semibold,
          fontSize: tablet ? 30 : 24,
          lineHeight: tablet ? 34 : undefined,
          color: t.text,
        }}
      >
        {busy
          ? 'Signing you in...'
          : tablet
            ? 'Point the camera at the QR code'
            : 'Point at the QR code'}
      </Text>
      <Text
        style={[
          text.body,
          {
            marginTop: tablet ? 10 : 8,
            maxWidth: tablet ? 400 : 300,
            textAlign: align,
            fontSize: tablet ? 16 : 15,
            lineHeight: tablet ? 26 : 23,
            color: t.textMuted,
          },
        ]}
      >
        {busy && pairingUrl
          ? `Linking ${device} to ${hostOf(pairingUrl)}`
          : `It signs ${device} in to your server. No password needed.`}
      </Text>
    </>
  );
  const bottomBlock = (
    <>
      {failure !== null ? (
        <View style={{ gap: 10 }}>
          <Banner
            testID="scanner-error"
            tone={failure.kind === 'tls' ? 'warn' : 'err'}
            icon={failure.kind === 'tls' ? ShieldAlert : undefined}
            title={
              failure.kind === 'tls'
                ? 'Self-signed certificate'
                : failure.kind === 'rate_limited'
                  ? 'Too many attempts'
                  : codeSpent
                    ? 'That code was already used'
                    : 'Sign-in failed'
            }
          >
            {failure.message}
          </Banner>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {failure.kind === 'tls' ? (
              <Button
                testID="btn-scanner-trust-cert"
                label="How to fix this"
                variant="secondary"
                disabled={busy}
                style={{ flex: 1 }}
                onPress={() => navigation.navigate('TrustCert')}
              />
            ) : null}
            <Button
              testID="btn-scan-retry"
              label={codeSpent ? 'Scan again' : 'Try again'}
              variant="secondary"
              disabled={busy}
              style={{ flex: 1 }}
              onPress={retry}
            />
          </View>
        </View>
      ) : null}
      {iosAuthDenied ? (
        <View testID="scanner-permission-denied" style={{ gap: 10 }}>
          <Banner tone="warn" icon={CameraIcon} title="Camera access is off">
            bookkeeprr only uses the camera to read the sign-in code. Turn it on in Settings, or
            enter the server address instead.
          </Banner>
          <Button
            testID="btn-open-settings"
            label="Open Settings"
            icon={Smartphone}
            onPress={() => {
              void Linking.openSettings();
            }}
          />
        </View>
      ) : null}
      <Pressable
        testID="btn-scanner-manual"
        accessibilityRole="button"
        onPress={enterAddress}
        style={[
          roundBtn,
          {
            height: m3 ? 48 : 52,
            borderRadius: m3 ? 24 : 16,
            paddingHorizontal: 24,
            flexDirection: 'row',
            gap: 8,
          },
        ]}
      >
        <Globe size={18} color={t.text} />
        <Text style={[text.button, { fontSize: 16, color: t.text }]}>
          Enter server address instead
        </Text>
      </Pressable>
    </>
  );

  const flatSteps = (
    <>
      {titleBlock}
      {busy ? null : <TabletSteps />}
      <View style={{ marginTop: 28, alignSelf: 'stretch', gap: 12 }}>{bottomBlock}</View>
    </>
  );

  return (
    <View testID="screen-scanner" style={{ flex: 1, backgroundColor: t.bg }}>
      {/* Full-bleed camera feed behind the chrome. */}
      <View
        testID="scanner-camera-area"
        style={
          tabletop && fold.lineY !== null
            ? // Tabletop: the preview stays above the fold.
              {
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: fold.lineY - fold.hingeGap / 2,
              }
            : { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }
        }
      >
        {permission === 'pending' ? null : (
          // Camera is a React.lazy component; without Suspense it throws.
          <Suspense fallback={null}>
            <Camera
              ref={cameraRef}
              testID="scanner-camera"
              style={{ flex: 1 }}
              scanBarcode
              showFrame={false}
              onReadCode={onReadCode}
            />
          </Suspense>
        )}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: t.scrim,
            opacity: 0.35,
          }}
        />
      </View>

      <View
        style={{
          paddingTop: insets.top + 4,
          paddingHorizontal: 12,
          flexDirection: 'row',
          justifyContent: 'space-between',
        }}
      >
        <Pressable
          testID="btn-scanner-back"
          accessibilityRole="button"
          accessibilityLabel="Close scanner"
          onPress={() => navigation.goBack()}
          style={[roundBtn, { width: 44 }]}
        >
          <X size={22} color={t.text} />
        </Pressable>
        {tablet ? null : (
          <Pressable
            testID="btn-scanner-help"
            accessibilityRole="button"
            onPress={() => setHelp(true)}
            style={[roundBtn, { paddingHorizontal: 16 }]}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
              Where&apos;s the code?
            </Text>
          </Pressable>
        )}
      </View>

      {tabletop ? (
        <TabletopSplit
          testID="scanner-tabletop"
          top={
            <View
              testID="scanner-tabletop-camera"
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 24 }}
            >
              {frame}
            </View>
          }
          bottom={
            <ScrollView
              testID="scanner-tabletop-controls"
              contentContainerStyle={{
                alignItems: 'center',
                paddingHorizontal: 40,
                paddingTop: 24,
                paddingBottom: insets.bottom + 24,
              }}
            >
              <View style={{ width: '100%', maxWidth: 400, alignItems: 'center' }}>
                {titleBlock}
                {busy ? null : <TabletSteps />}
                <View style={{ marginTop: 28, alignSelf: 'stretch', gap: 12 }}>{bottomBlock}</View>
              </View>
            </ScrollView>
          }
        />
      ) : tablet && splitAtFold && twoPane ? (
        // Unfolded, flat: the camera frame in the left half, the steps in the
        // right half, cut at the fold (no divider: the camera runs behind both).
        <FoldSplit
          testID="scanner-fold"
          divider={false}
          left={
            <View
              testID="scanner-fold-camera"
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}
            >
              {frame}
            </View>
          }
          right={
            <ScrollView
              testID="scanner-fold-controls"
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                paddingHorizontal: 32,
                paddingTop: 16,
                paddingBottom: insets.bottom + 24,
              }}
            >
              <View style={{ width: '100%', maxWidth: 400 }}>{flatSteps}</View>
            </ScrollView>
          }
        />
      ) : tablet && splitAtFold ? (
        // Narrow unfolded window: one scrolling column.
        <ScrollView
          testID="scanner-fold-column"
          contentContainerStyle={{
            flexGrow: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 24,
            paddingHorizontal: 24,
            paddingBottom: insets.bottom + 32,
          }}
        >
          {frame}
          <View style={{ width: '100%', maxWidth: 400 }}>{flatSteps}</View>
        </ScrollView>
      ) : tablet ? (
        <View
          testID="scanner-tablet"
          style={{
            flex: 1,
            flexDirection: twoPane ? 'row' : 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: twoPane ? 80 : 40,
            paddingHorizontal: 40,
            paddingBottom: insets.bottom + 40,
          }}
        >
          {frame}
          <ScrollView
            style={{ flexGrow: 0, width: '100%', maxWidth: 400 }}
            contentContainerStyle={{ alignItems: twoPane ? 'flex-start' : 'center' }}
          >
            {titleBlock}
            {busy ? null : <TabletSteps />}
            <View style={{ marginTop: 28, alignSelf: 'stretch', gap: 12 }}>{bottomBlock}</View>
          </ScrollView>
        </View>
      ) : (
        <>
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 32,
            }}
          >
            {frame}
            {titleBlock}
          </View>
          <View style={{ paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 16, gap: 12 }}>
            {bottomBlock}
          </View>
        </>
      )}

      <Sheet
        open={help}
        onClose={() => setHelp(false)}
        label="Where to find the QR code"
        testID="scanner-help-sheet"
      >
        <SheetHeader title="Find the code on the web" onClose={() => setHelp(false)} />
        <ScannerHelp onDone={() => setHelp(false)} />
      </Sheet>
    </View>
  );
}

/** Where to find the code, always visible on tablets (the phone opens it in a sheet). */
function TabletSteps() {
  const t = useTheme().tokens;
  return (
    <View testID="scanner-steps" style={{ marginTop: 28, alignSelf: 'stretch' }}>
      <Text style={[text.eyebrow, { color: t.textMuted }]}>Where&apos;s the code?</Text>
      <View style={{ marginTop: 12, gap: 12 }}>
        {TABLET_STEPS.map((step, i) => (
          <View key={step} style={{ flexDirection: 'row', gap: 12 }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.primary,
              }}
            >
              <Text style={{ fontFamily: fonts.mono.medium, fontSize: 12.5, color: t.primaryFg }}>
                {i + 1}
              </Text>
            </View>
            <Text style={[text.body, { flex: 1, paddingTop: 3, color: t.text }]}>{step}</Text>
          </View>
        ))}
      </View>
      <Text style={[text.bodySm, { marginTop: 12, fontSize: 13.5, color: t.textMuted }]}>
        Codes work once and expire after 5 minutes.
      </Text>
    </View>
  );
}

const TABLET_STEPS = [
  'Open bookkeeprr in a browser and sign in.',
  'Open your avatar menu, then Account.',
  'Choose Sign in another device. A QR code appears.',
];

const HELP_STEPS = [
  'Open bookkeeprr in a browser and sign in.',
  'Tap your avatar, then Account.',
  'Choose Sign in another device. A QR code appears.',
];

function ScannerHelp({ onDone }: { onDone: () => void }) {
  const t = useTheme().tokens;
  return (
    <View style={{ gap: 16, paddingTop: 4, paddingHorizontal: 20 }}>
      <View style={{ gap: 12 }}>
        {HELP_STEPS.map((s, i) => (
          <View key={s} style={{ flexDirection: 'row', gap: 12 }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.primary,
              }}
            >
              <Text style={{ fontFamily: fonts.mono.medium, fontSize: 12.5, color: t.primaryFg }}>
                {i + 1}
              </Text>
            </View>
            <Text style={[text.body, { flex: 1, paddingTop: 3, color: t.text }]}>{s}</Text>
          </View>
        ))}
      </View>
      <Text style={[text.bodySm, { fontSize: 13.5, color: t.textMuted }]}>
        Codes work once and expire after 5 minutes.
      </Text>
      <Button testID="btn-scanner-help-done" label="Got it" size="lg" onPress={onDone} />
    </View>
  );
}

/** Camera permission denied (mock Scanner `denied`). */
function CameraDenied({ onBack, onManual }: { onBack: () => void; onManual: () => void }) {
  const t = useTheme().tokens;
  const { tablet, android } = useOnb();
  return (
    <OnbScreen testID="screen-scanner" title="Scan QR code" onBack={onBack} center plain>
      <View
        testID="scanner-permission-denied"
        style={{ alignItems: 'center', paddingVertical: 40 }}
      >
        <IconTile icon={CameraIcon} size={64} muted tone="elevated" />
        <Text
          accessibilityRole="header"
          style={{ marginTop: 20, fontFamily: fonts.display.semibold, fontSize: 24, color: t.text }}
        >
          Camera access is off
        </Text>
        <Text
          style={[
            text.body,
            {
              marginTop: 8,
              maxWidth: 300,
              textAlign: 'center',
              lineHeight: 23,
              color: t.textMuted,
            },
          ]}
        >
          {`bookkeeprr only uses the camera to read the sign-in code. ${
            tablet && android ? 'Allow it in app settings' : 'Turn it on in Settings'
          }, or enter the server address instead.`}
        </Text>
        <View
          style={{
            marginTop: 28,
            alignSelf: tablet ? 'center' : 'stretch',
            width: tablet ? '100%' : undefined,
            maxWidth: tablet ? 380 : undefined,
          }}
        >
          <Actions>
            <Button
              testID="btn-open-settings"
              label={tablet && android ? 'Open app settings' : 'Open Settings'}
              icon={tablet ? (android ? undefined : TabletIcon) : Smartphone}
              size="lg"
              onPress={() => {
                void Linking.openSettings();
              }}
            />
            <Button
              testID="btn-scanner-manual"
              label="Enter server address"
              size="lg"
              variant={tablet && android ? 'link' : 'secondary'}
              onPress={onManual}
            />
          </Actions>
        </View>
      </View>
    </OnbScreen>
  );
}
