import { classifyServerUrl } from '@bookkeeprr/logic';
import { UnencryptedNote } from '@/features/system/UnencryptedNote';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Fingerprint, KeyRound, Lock, LockOpen, QrCode, Server, Shield } from 'lucide-react-native';
import { Badge, Glass } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useOnboarding } from '@/state/onboardingStore';
import {
  chooseNewPassword,
  fetchOidcInfo,
  NativeAuthError,
  signInWithPassword,
  verifyTwoFactor,
  type SignInStep,
} from '@/auth/native-sign-in';
import { useBrowserSignIn } from '@/auth/useBrowserSignIn';
import type { OnboardingStackParamList } from '@/navigation/types';
import { OfflineGate } from './Offline';
import {
  Chevron,
  ErrorBox,
  Fine,
  H1,
  hostOf,
  IconTile,
  InfoCard,
  OnbScreen,
  OrDivider,
  OtpInput,
  ServerChip,
  Strength,
} from './ui';
import { useFinishSignIn } from './useFinishSignIn';
import { Actions, OnbButton as Button, OnbTextField as TextField, useOnb } from './tabletUi';

const DEFAULT_SSO_LABEL = 'Sign in with SSO';

type Step =
  | { kind: 'signin' }
  | { kind: 'totp'; challengeToken: string }
  | { kind: 'newpw'; changeToken: string };

function messageFor(e: unknown): string {
  if (e instanceof NativeAuthError) return e.message;
  return 'Sign-in failed. Try again.';
}

/** Recovery codes are XXXX-XXXX-XXXX (server `RECOVERY_CODE_PATTERN`). */
export function formatRecoveryCode(input: string): string {
  const raw = input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  return raw.match(/.{1,4}/g)?.join('-') ?? '';
}

/**
 * Tablet landscape context-pane card: which server this sign-in is for
 * (the portrait layout shows the server chip in the form instead).
 */
function ServerCard() {
  const t = useTokens();
  const { serverUrl } = useOnboarding();
  const secure = /^https:\/\//i.test(serverUrl);
  return (
    <Glass
      testID="onb-server-card"
      radius={16}
      style={{
        maxWidth: 360,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 14,
      }}
    >
      <IconTile icon={Server} size={40} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[text.eyebrow, { fontSize: 10.5, color: t.textMuted }]}>Signing in to</Text>
        <Text
          numberOfLines={1}
          style={{ marginTop: 2, fontFamily: fonts.mono.regular, fontSize: 13.5, color: t.text }}
        >
          {hostOf(serverUrl)}
        </Text>
      </View>
      {secure ? (
        <Badge tone="ok" icon={Lock}>
          Secure
        </Badge>
      ) : (
        <Badge tone="warn" icon={LockOpen}>
          HTTP
        </Badge>
      )}
    </Glass>
  );
}

// ------------------------------------------------------------- two-factor ---

function TwoFactor({
  onBack,
  onVerify,
}: {
  onBack: () => void;
  /** Resolves on success; rejects with the message to show. */
  onVerify: (code: string) => Promise<void>;
}) {
  const t = useTokens();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = recovery ? code.replace(/-/g, '').length === 12 : code.length === 6;
  const busyRef = useRef(false);
  const { tablet, m3 } = useOnb();

  const verify = useCallback(
    async (value: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setErr(null);
      try {
        await onVerify(value);
      } catch (e: unknown) {
        setErr(messageFor(e));
        setCode('');
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [onVerify],
  );

  const verifyButton = (
    <Button
      testID="btn-verify"
      label="Verify"
      size="lg"
      loading={busy}
      disabled={!ready}
      onPress={() => {
        void verify(code);
      }}
    />
  );
  const toggleButton = (
    <Button
      testID="btn-toggle-recovery"
      label={recovery ? 'Use authenticator code' : 'Use a recovery code'}
      icon={KeyRound}
      variant="link"
      style={tablet ? undefined : { alignSelf: 'flex-start', paddingHorizontal: 0 }}
      onPress={() => {
        setRecovery((v) => !v);
        setCode('');
        setErr(null);
      }}
    />
  );
  return (
    <OnbScreen
      testID="screen-two-factor"
      onBack={onBack}
      title={m3 ? 'Two-factor' : undefined}
      aside={<ServerCard />}
      footer={
        tablet ? (
          <Actions between>
            {verifyButton}
            {toggleButton}
          </Actions>
        ) : (
          verifyButton
        )
      }
    >
      <H1
        sub={
          recovery
            ? 'Enter one of the recovery codes you saved when you turned on two-factor.'
            : 'Enter the 6-digit code from your authenticator app.'
        }
      >
        Two-factor check
      </H1>
      <View style={{ gap: 20 }}>
        {err ? <ErrorBox testID="two-factor-error">{err}</ErrorBox> : null}
        {recovery ? (
          <View style={{ gap: 8 }}>
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
              Recovery code
            </Text>
            <TextInput
              disableFullscreenUI
              testID="input-recovery"
              accessibilityLabel="Recovery code"
              autoFocus
              autoCapitalize="characters"
              autoCorrect={false}
              value={code}
              placeholder="XXXX-XXXX-XXXX"
              placeholderTextColor={t.textMuted}
              onChangeText={(v) => setCode(formatRecoveryCode(v))}
              onSubmitEditing={() => {
                if (ready) void verify(code);
              }}
              selectionColor={t.primary}
              style={{
                height: 52,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: err ? t.err : t.input,
                backgroundColor: t.sunken,
                color: t.text,
                textAlign: 'center',
                fontFamily: fonts.mono.medium,
                fontSize: 20,
                letterSpacing: 3,
              }}
            />
          </View>
        ) : (
          <OtpInput
            value={code}
            invalid={!!err}
            onChange={(v) => {
              setCode(v);
              // Auto-submit a full code.
              if (v.length === 6) void verify(v);
            }}
          />
        )}
        {tablet ? null : toggleButton}
      </View>
    </OnbScreen>
  );
}

// ---------------------------------------------------------- new password ---

function NewPassword({
  onBack,
  onSave,
}: {
  onBack: () => void;
  onSave: (password: string) => Promise<void>;
}) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mismatch = b.length > 0 && a !== b;
  const confirmRef = useRef<TextInput>(null);
  const { m3 } = useOnb();
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSave(a);
    } catch (e: unknown) {
      setErr(messageFor(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <OnbScreen
      testID="screen-new-password"
      onBack={onBack}
      title={m3 ? 'New password' : undefined}
      aside={<ServerCard />}
      footer={
        <Button
          testID="btn-save-password"
          label="Save and continue"
          size="lg"
          loading={busy}
          disabled={a.length < 8 || a !== b}
          onPress={() => {
            void save();
          }}
        />
      }
    >
      <H1 sub="An admin gave you a temporary password. Pick one only you know before continuing.">
        Choose your password
      </H1>
      <View style={{ gap: 20 }}>
        {err ? <ErrorBox testID="new-password-error">{err}</ErrorBox> : null}
        <View>
          <TextField
            testID="input-new-password"
            label="New password"
            value={a}
            onChangeText={setA}
            secureTextEntry
            autoComplete="new-password"
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
          <Strength pw={a} />
        </View>
        <TextField
          testID="input-confirm-password"
          label="Confirm new password"
          value={b}
          onChangeText={setB}
          secureTextEntry
          autoComplete="new-password"
          error={mismatch ? "Doesn't match." : undefined}
          inputRef={confirmRef}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (a.length >= 8 && a === b) void save();
          }}
        />
      </View>
    </OnbScreen>
  );
}

// --------------------------------------------------------------- sign in ---

function SignInFlow() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const t = useTokens();
  const { serverUrl, certFingerprint, handshake, httpsFailedFor } = useOnboarding();
  const finish = useFinishSignIn();
  const modes = handshake?.supported_auth_modes ?? ['password'];
  const passwordOn = modes.includes('password');
  const ssoOn = modes.includes('oidc');
  const proxyOn = modes.includes('forward_auth');

  const [step, setStep] = useState<Step>({ kind: 'signin' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const { twoPane, m3 } = useOnb();
  const [ssoLabel, setSsoLabel] = useState(DEFAULT_SSO_LABEL);
  const passwordRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!ssoOn) return;
    let live = true;
    fetchOidcInfo(serverUrl)
      .then((info) => {
        if (live && info?.buttonLabel) setSsoLabel(info.buttonLabel);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [ssoOn, serverUrl]);

  const browser = useBrowserSignIn({
    serverUrl,
    certFingerprint,
    onSignedIn: (creds) => finish(creds, 'sso', null),
  });

  const advance = useCallback(
    async (next: SignInStep, account: string) => {
      if (next.kind === 'done') await finish(next.creds, 'password', account);
      else if (next.kind === 'totp') setStep({ kind: 'totp', challengeToken: next.challengeToken });
      else setStep({ kind: 'newpw', changeToken: next.changeToken });
    },
    [finish],
  );

  const submit = async () => {
    // The Return key reaches here too: never race an open SSO / proxy sign-in.
    if (!email.trim() || !password || busy || browser.busy !== null) return;
    setBusy(true);
    setErr(null);
    try {
      const next = await signInWithPassword(serverUrl, email, password, certFingerprint);
      await advance(next, email.trim());
    } catch (e: unknown) {
      setErr(messageFor(e));
      setShake((s) => s + 1);
    } finally {
      setBusy(false);
    }
  };

  const backToSignIn = useCallback(() => {
    setStep({ kind: 'signin' });
    setPassword('');
  }, []);

  // Back on the two-factor or new-password step returns to the sign-in step
  // instead of leaving the screen and losing the email. Android hardware back
  // is caught here; the iOS swipe-back is a native dismiss that a beforeRemove
  // listener can't stop, so it's off while a sub-step shows. beforeRemove
  // catches any other back action; a replace or reset passes.
  const onSubStep = step.kind !== 'signin';
  useEffect(() => {
    if (!onSubStep) return undefined;
    navigation.setOptions({ gestureEnabled: false });
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backToSignIn();
      return true;
    });
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      // Finishing sign-in replaces the screen; a reset (the root returning to
      // onboarding) clears it. Neither is a back step.
      const type = e.data.action.type;
      if (type === 'REPLACE' || type === 'RESET') return;
      e.preventDefault();
      backToSignIn();
    });
    return () => {
      sub.remove();
      unsubscribe();
      // Back on the sign-in step, or unmounted while the screen stays (e.g.
      // OfflineGate): never leave the swipe-back off.
      navigation.setOptions({ gestureEnabled: true });
    };
  }, [navigation, onSubStep, backToSignIn]);

  if (step.kind === 'totp') {
    return (
      <TwoFactor
        onBack={backToSignIn}
        onVerify={async (code) => {
          const next = await verifyTwoFactor(serverUrl, step.challengeToken, code, certFingerprint);
          await advance(next, email.trim());
        }}
      />
    );
  }
  if (step.kind === 'newpw') {
    return (
      <NewPassword
        onBack={backToSignIn}
        onSave={async (pw) => {
          const creds = await chooseNewPassword(serverUrl, step.changeToken, pw, certFingerprint);
          await finish(creds, 'password', email.trim());
        }}
      />
    );
  }

  const ssoOnly = ssoOn && !passwordOn;
  const shownError = err ?? browser.error;
  const anyBusy = busy || browser.busy !== null;

  return (
    <OnbScreen
      testID="screen-sign-in"
      onBack={() => navigation.goBack()}
      step={2}
      total={2}
      title={m3 ? 'Sign in' : undefined}
      aside={<ServerCard />}
    >
      <View style={{ gap: 20 }}>
        <View style={{ marginTop: 12 }}>
          <Text
            accessibilityRole="header"
            style={{
              fontFamily: fonts.display.semibold,
              fontSize: 30,
              lineHeight: 33,
              letterSpacing: -0.6,
              color: t.text,
            }}
          >
            Welcome back
          </Text>
          <Text style={[text.body, { fontSize: 15.5, marginTop: 10, color: t.textMuted }]}>
            Sign in to pick up where you left off.
          </Text>
        </View>
        {twoPane ? null : <ServerChip url={serverUrl} onChange={() => navigation.goBack()} />}
        {classifyServerUrl(serverUrl) === 'home-http' ? (
          <UnencryptedNote httpsFailed={httpsFailedFor === serverUrl} />
        ) : null}
        {shownError ? (
          <ErrorBox testID="signin-error" shakeKey={shake}>
            {shownError}
          </ErrorBox>
        ) : null}
        {passwordOn ? (
          <>
            <TextField
              testID="input-email"
              label="Email"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setErr(null);
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoComplete="username"
              invalid={!!err}
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <TextField
              testID="input-password"
              label="Password"
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setErr(null);
              }}
              secureTextEntry
              autoComplete="password"
              invalid={!!err}
              inputRef={passwordRef}
              returnKeyType="go"
              onSubmitEditing={() => {
                void submit();
              }}
            />
            <Actions between>
              <Button
                testID="btn-sign-in"
                label="Sign in"
                size="lg"
                loading={busy}
                disabled={!email.trim() || !password || anyBusy}
                onPress={() => {
                  void submit();
                }}
              />
              {m3 ? (
                <Button
                  testID="btn-change-server"
                  label="Change server"
                  variant="link"
                  onPress={() => navigation.goBack()}
                />
              ) : null}
            </Actions>
          </>
        ) : null}
        {ssoOn ? (
          <>
            {!ssoOnly ? <OrDivider /> : null}
            <Actions>
              <Button
                testID="btn-sso"
                label={ssoLabel}
                icon={Fingerprint}
                size="lg"
                variant={ssoOnly ? 'primary' : 'secondary'}
                loading={browser.busy === 'sso'}
                disabled={anyBusy}
                style={m3 && !ssoOnly ? { width: '100%' } : undefined}
                onPress={() => {
                  setErr(null);
                  void browser.start('sso');
                }}
              />
            </Actions>
            {ssoOnly ? (
              <Fine center>Email and password sign-in is turned off on this server.</Fine>
            ) : null}
          </>
        ) : null}
        {proxyOn ? (
          <Button
            testID="btn-proxy-sign-in"
            label="Sign in through your proxy"
            icon={Shield}
            variant="link"
            loading={browser.busy === 'proxy'}
            disabled={anyBusy}
            onPress={() => {
              setErr(null);
              void browser.start('proxy');
            }}
          />
        ) : null}
        <InfoCard
          testID="btn-scan-instead"
          dashed
          icon={QrCode}
          title="Signed in on the web?"
          desc="Scan a QR code instead of typing."
          trailing={<Chevron />}
          onPress={() => navigation.navigate('Scanner')}
        />
        <View style={{ borderTopWidth: 1, borderTopColor: t.border, paddingTop: 16 }}>
          <Fine>
            New here or forgot your password? Ask the person who runs this server. They can invite
            you or reset it.
          </Fine>
        </View>
      </View>
    </OnbScreen>
  );
}

export default function SignIn() {
  const navigation = useNavigation();
  return (
    <OfflineGate onBack={() => navigation.goBack()}>
      <SignInFlow />
    </OfflineGate>
  );
}
