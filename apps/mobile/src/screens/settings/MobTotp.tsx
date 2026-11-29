/**
 * MobTotp — Two-factor authentication management screen for mobile.
 *
 * Supports:
 *  - Setup: calls /api/auth/me/totp/setup, shows otpauth URI + secret (no QR — react-native-qrcode-svg
 *    is not installed). User scans URI or types the secret manually, then confirms their current
 *    password and enters a code to enable (403 wrong password / 429 locked out shown inline; 409
 *    when 2FA is already on returns to the enabled view).
 *  - Enabled state: shows "2FA is on" + disable / regenerate recovery codes actions.
 *
 * react-native-qrcode-svg is not installed — falls back to URI copy-to-clipboard.
 */

import { useState, useCallback } from 'react';
import { View, Text, Clipboard, Linking, Share } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { ShieldCheck, ShieldOff, RefreshCw, Copy, Share as ShareIcon } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Button,
  Card,
  CodeBox,
  Lead,
  Screen,
  Skeleton,
  SwitchRow,
  TextField,
  toast,
  useDeviceNoun,
} from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient, ApiError } from '@/api/client';
import { useQueryClient } from '@tanstack/react-query';
import { ACCOUNT_KEY } from '@/api/hooks/useAccount';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';

type Me = {
  id: number;
  username: string;
  authSource: string;
  totpEnabledAt: number | null;
};

type SetupData = {
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
};

type Step = 'idle' | 'scan' | 'verify' | 'codes' | 'disable' | 'regen' | 'regen-result';

export default function MobTotp() {
  const t = useTokens();
  const device = useDeviceNoun();
  const navigation = useNavigation();
  const { state, signOut } = useAuth();

  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const online = useIsOnline();
  const { gate } = useOnlineGate();

  const [step, setStep] = useState<Step>('idle');
  const [setupData, setSetupData] = useState<SetupData | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [password, setPassword] = useState('');
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function getClient() {
    if (state.status !== 'authenticated') throw new Error('Not authenticated');
    return createApiClient(state.creds, { onAuthFail: () => signOut() });
  }

  // Account (and anything reading /me) shows the two-factor state: refresh it
  // now rather than after its stale time.
  const qc = useQueryClient();
  function refreshAccount() {
    void qc.invalidateQueries({ queryKey: ACCOUNT_KEY });
    void qc.invalidateQueries({ queryKey: ['me'] });
  }

  const loadMe = useCallback(async () => {
    if (state.status !== 'authenticated') return;
    setLoading(true);
    try {
      const client = getClient();
      const data = await client.get<{ user: Me }>('/api/auth/me');
      setMe(data.user);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, [state.status]);

  useFocusEffect(
    useCallback(() => {
      void loadMe();
    }, [loadMe]),
  );

  function copyToClipboard(text: string) {
    Clipboard.setString(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleStartSetup() {
    setPending(true);
    setError(null);
    try {
      const client = getClient();
      const data = await client.post<SetupData>('/api/auth/me/totp/setup', {});
      setSetupData(data);
      setStep('scan');
    } catch (e) {
      setError(
        e instanceof ApiError
          ? ((e.body as { message?: string })?.message ?? 'Setup failed')
          : 'Setup failed',
      );
    } finally {
      setPending(false);
    }
  }

  async function handleEnable() {
    if (!setupData) return;
    if (!password) {
      setError('Enter your current password.');
      return;
    }
    if (totpCode.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const client = getClient();
      await client.post('/api/auth/me/totp/enable', {
        secret: setupData.secret,
        code: totpCode,
        recoveryCodes: setupData.recoveryCodes,
        currentPassword: password,
      });
      setPassword('');
      refreshAccount();
      setStep('codes');
    } catch (e) {
      const status = e instanceof ApiError ? e.status : null;
      const message = e instanceof ApiError ? (e.body as { message?: string })?.message : undefined;
      if (status === 409) {
        // Turned on elsewhere meanwhile: back to the enabled view, with the reason.
        setPassword('');
        setSetupData(null);
        setStep('idle');
        await loadMe();
        setError(message ?? 'Two-factor authentication is already on.');
      } else if (status === 403 || status === 429) {
        // Wrong password, a credential that may not change 2FA, or locked out:
        // the session stays (403 is not a sign-out), the error shows inline.
        setPassword('');
        setError(message ?? (status === 429 ? 'Too many attempts.' : 'Incorrect password.'));
      } else {
        setError(message ?? 'Invalid code.');
      }
    } finally {
      setPending(false);
    }
  }

  async function handleDisable() {
    if (!password) return;
    setPending(true);
    setError(null);
    try {
      // Through the Bearer client: a dead token (401) signs out, a hung server
      // times out, and connectivity is tracked like every other call.
      await getClient().delete('/api/auth/me/totp', { password });
      setPassword('');
      setStep('idle');
      refreshAccount();
      await loadMe();
    } catch (e) {
      const status = e instanceof ApiError ? e.status : null;
      const message = e instanceof ApiError ? (e.body as { message?: string })?.message : undefined;
      if (status === 403 || status === 429) {
        // Wrong password or locked out: the session stays (403 is not a sign-out).
        setPassword('');
        setError(message ?? (status === 429 ? 'Too many attempts.' : 'Incorrect password.'));
      } else if (status === 0) {
        setError("Couldn't reach the server. Try again.");
      } else {
        setError(message ?? 'Something went wrong.');
      }
    } finally {
      setPending(false);
    }
  }

  async function handleRegen() {
    if (!password) return;
    setPending(true);
    setError(null);
    try {
      const client = getClient();
      const data = await client.post<{ recoveryCodes: string[] }>(
        '/api/auth/me/totp/recovery-codes/regenerate',
        { password },
      );
      setNewCodes(data.recoveryCodes);
      setPassword('');
      refreshAccount();
      setStep('regen-result');
    } catch (e) {
      setError(
        e instanceof ApiError
          ? ((e.body as { message?: string })?.message ?? 'Incorrect password.')
          : 'Incorrect password.',
      );
    } finally {
      setPending(false);
    }
  }

  const STEPS = ['Add', 'Verify', 'Save codes'] as const;
  const stepIndex = step === 'scan' ? 0 : step === 'verify' ? 1 : 2;
  const [saved, setSaved] = useState(false);

  function closeSheet() {
    setStep('idle');
    setPassword('');
    setError(null);
  }

  const showFlow = step === 'scan' || step === 'verify' || step === 'codes';
  const needsPassword = step === 'disable' || step === 'regen';

  return (
    <>
      <Screen
        testID="screen-mob-totp"
        title="Two-factor"
        back={{ label: 'Account', onPress: () => navigation.goBack() }}
      >
        {showFlow ? (
          <View
            testID="totp-steps"
            accessibilityLabel={`Step ${stepIndex + 1} of 3`}
            style={{ flexDirection: 'row', gap: 6, marginBottom: 20 }}
          >
            {STEPS.map((label, i) => (
              <View key={label} style={{ flex: 1 }}>
                <View
                  style={{
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: i <= stepIndex ? t.primary : t.elevated2,
                  }}
                />
                <Text
                  style={{
                    marginTop: 6,
                    fontFamily: i === stepIndex ? fonts.sans.semibold : fonts.sans.regular,
                    fontSize: 12,
                    color: i === stepIndex ? t.text : t.textMuted,
                  }}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {!online && me === null ? (
          <SettingsOfflineState />
        ) : loading ? (
          <Skeleton variant="card" height={120} />
        ) : me === null ? (
          <Text style={[text.bodySm, { color: t.err, padding: 24, textAlign: 'center' }]}>
            Could not load account info.
          </Text>
        ) : me.authSource !== 'local' ? (
          <Card title="Managed elsewhere" testID="totp-external">
            <Text style={[text.body, { fontSize: 14, color: t.textMuted }]}>
              Two-factor authentication is not available for accounts authenticated via an external
              provider.
            </Text>
          </Card>
        ) : (step === 'idle' || needsPassword) && me.totpEnabledAt == null ? (
          <View style={{ gap: 16 }}>
            <Card title="Off" testID="totp-status">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <ShieldOff size={20} color={t.textMuted} strokeWidth={1.75} />
                <Text style={[text.body, { flex: 1, fontSize: 14, color: t.textMuted }]}>
                  Two-factor authentication is not enabled. Add a code from an authenticator app to
                  protect your account.
                </Text>
              </View>
            </Card>
            <Button
              testID="btn-setup-totp"
              label="Set up two-factor authentication"
              size="lg"
              loading={pending}
              onPress={gate(() => void handleStartSetup())}
            />
            {error ? <Text style={[text.bodySm, { color: t.err }]}>{error}</Text> : null}
          </View>
        ) : (step === 'idle' || needsPassword) && me.totpEnabledAt != null ? (
          <View style={{ gap: 16 }}>
            <Card title="On" testID="totp-status">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <ShieldCheck size={20} color={t.ok} strokeWidth={1.75} />
                <Text style={[text.body, { flex: 1, fontSize: 14, color: t.text }]}>
                  Two-factor authentication is enabled.
                </Text>
              </View>
            </Card>
            <Button
              testID="btn-regen-totp"
              label="Regenerate recovery codes"
              variant="secondary"
              icon={RefreshCw}
              onPress={() => {
                setStep('regen');
                setPassword('');
                setError(null);
              }}
            />
            <Button
              testID="btn-disable-totp"
              label="Turn off two-factor"
              variant="danger"
              icon={ShieldOff}
              onPress={() => {
                setStep('disable');
                setPassword('');
                setError(null);
              }}
            />
            {error && step === 'idle' ? (
              <Text style={[text.bodySm, { color: t.err }]}>{error}</Text>
            ) : null}
          </View>
        ) : step === 'scan' && setupData ? (
          <View style={{ gap: 16 }}>
            <Text style={{ fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}>
              Add bookkeeprr to your authenticator
            </Text>
            <Lead>
              {`On ${device}, tap the button to open your authenticator app. On another device, type the setup key.`}
            </Lead>
            <Button
              testID="btn-totp-open-app"
              label="Add to authenticator app"
              icon={ShieldCheck}
              size="lg"
              onPress={() =>
                void Linking.openURL(setupData.otpauthUri).catch(() =>
                  toast({ message: 'No authenticator app found. Type the setup key instead.' }),
                )
              }
            />
            <View style={{ gap: 8 }}>
              <Text style={[text.eyebrow, { color: t.textMuted }]}>Setup key</Text>
              <CodeBox
                value={setupData.secret}
                copyLabel="Copy setup key"
                onCopy={() => {
                  copyToClipboard(setupData.secret);
                  toast({ message: 'Setup key copied' });
                }}
                testID="totp-secret"
              />
            </View>
            <Button
              testID="btn-totp-continue"
              label="I've added it"
              variant="link"
              onPress={() => {
                setStep('verify');
                setTotpCode('');
                setPassword('');
                setError(null);
              }}
            />
          </View>
        ) : step === 'verify' ? (
          <View style={{ gap: 16 }}>
            <Text style={{ fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}>
              Enter the 6-digit code
            </Text>
            <Lead>
              From the bookkeeprr entry in your authenticator app, with your current password to
              confirm.
            </Lead>
            <TextField
              testID="input-enable-password"
              label="Current password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="password"
            />
            <TextField
              testID="input-totp-code"
              label="Authentication code"
              value={totpCode}
              onChangeText={(v) => setTotpCode(v.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={6}
            />
            {error ? (
              <Text style={[text.bodySm, { color: t.err }]} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            <Button
              testID="btn-totp-verify"
              label="Verify"
              size="lg"
              disabled={totpCode.length !== 6 || !password}
              loading={pending}
              onPress={gate(() => void handleEnable())}
            />
            <Button
              label="Back"
              variant="link"
              onPress={() => {
                setStep('scan');
                setError(null);
              }}
            />
          </View>
        ) : step === 'codes' && setupData ? (
          <RecoveryCodes
            title="Save your recovery codes"
            intro="Each code works once if you lose your authenticator. Keep them somewhere safe, like a password manager."
            codes={setupData.recoveryCodes}
            copied={copied}
            onCopy={() => copyToClipboard(setupData.recoveryCodes.join('\n'))}
            saved={saved}
            onSaved={setSaved}
            doneLabel="Done, two-factor is on"
            doneTestID="btn-totp-done"
            onDone={() => {
              setStep('idle');
              setSaved(false);
              void loadMe();
            }}
          />
        ) : step === 'regen-result' && newCodes ? (
          <RecoveryCodes
            title="New recovery codes"
            intro="Your old codes no longer work. Save these somewhere safe."
            codes={newCodes}
            copied={copied}
            onCopy={() => copyToClipboard(newCodes.join('\n'))}
            saved={saved}
            onSaved={setSaved}
            doneLabel="Done"
            doneTestID="btn-regen-done"
            onDone={() => {
              setStep('idle');
              setNewCodes(null);
              setSaved(false);
            }}
          />
        ) : null}
      </Screen>

      <AdaptiveSheet
        testID="totp-password-sheet"
        open={needsPassword}
        onClose={closeSheet}
        label={step === 'disable' ? 'Turn off two-factor' : 'Regenerate recovery codes'}
        avoidKeyboard
        title={step === 'disable' ? 'Turn off two-factor?' : 'Regenerate recovery codes?'}
        sub={
          step === 'disable'
            ? 'Confirm your password to turn off two-factor authentication.'
            : 'Confirm your password to get 10 new recovery codes. Existing codes stop working.'
        }
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
          <TextField
            testID={step === 'disable' ? 'input-disable-password' : 'input-regen-password'}
            label="Current password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="password"
            {...(error ? { error } : {})}
          />
          {step === 'disable' ? (
            <Button
              testID="btn-disable-totp-confirm"
              label="Turn off two-factor"
              variant="danger"
              size="lg"
              disabled={!password}
              loading={pending}
              onPress={gate(() => void handleDisable())}
            />
          ) : (
            <Button
              testID="btn-regen-confirm"
              label="Regenerate"
              size="lg"
              disabled={!password}
              loading={pending}
              onPress={gate(() => void handleRegen())}
            />
          )}
        </View>
      </AdaptiveSheet>
    </>
  );
}

function RecoveryCodes({
  title,
  intro,
  codes,
  copied,
  onCopy,
  saved,
  onSaved,
  doneLabel,
  doneTestID,
  onDone,
}: {
  title: string;
  intro: string;
  codes: string[];
  copied: boolean;
  onCopy: () => void;
  saved: boolean;
  onSaved: (v: boolean) => void;
  doneLabel: string;
  doneTestID: string;
  onDone: () => void;
}) {
  const t = useTokens();
  return (
    <View style={{ gap: 16 }}>
      <Text style={{ fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}>
        {title}
      </Text>
      <Lead>{intro}</Lead>
      <View
        testID="totp-codes"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          rowGap: 8,
          padding: 14,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
        }}
      >
        {codes.map((c) => (
          <Text
            key={c}
            selectable
            style={{ width: '50%', fontFamily: fonts.mono.regular, fontSize: 15, color: t.text }}
          >
            {c}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            testID="btn-totp-copy-codes"
            label={copied ? 'Copied' : 'Copy'}
            variant="secondary"
            icon={Copy}
            onPress={onCopy}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            testID="btn-totp-share-codes"
            label="Share"
            variant="secondary"
            icon={ShareIcon}
            onPress={() => void Share.share({ message: codes.join('\n') })}
          />
        </View>
      </View>
      <Card gap={0}>
        <SwitchRow
          testID="totp-saved"
          label="I've saved my recovery codes"
          on={saved}
          onChange={onSaved}
        />
      </Card>
      <Button testID={doneTestID} label={doneLabel} size="lg" disabled={!saved} onPress={onDone} />
    </View>
  );
}
