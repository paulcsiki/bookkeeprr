// Settings -> Account -> Sign in another device.
//
// Shows a QR the other device scans from its "Scan QR code" onboarding step.
// The QR carries a single-use pairing code that signs the scanner in as this
// user with full account access, so: the code is never logged or toasted, the
// timer only runs while the screen is focused, and every regenerate (manual or
// automatic) asks the server to revoke the code it replaces.
//
// The screen follows the code's real state (POST /pair-code/status every 2 s
// while focused, foregrounded and online): waiting (QR + countdown), scanned,
// done ("Signed in on <device>"), failed (with the reason) or expired. A code
// still waiting is revoked when the user leaves the screen or backgrounds the
// app, and a code minted after the user already left is revoked as soon as it
// arrives. Auto-renew near expiry happens only while waiting and at most
// MAX_PAIR_AUTO_RENEWALS times per visit (a connectivity blip neither drops
// the code nor resets that count); then the code runs out and reads expired.
// A scanned code that never finishes reads expired after SCANNED_TIMEOUT_MS.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View, Text, Pressable } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { CircleCheck, TriangleAlert } from 'lucide-react-native';
import {
  buildPairLink,
  MAX_PAIR_AUTO_RENEWALS,
  normalizeServerUrl,
  PAIR_CODE_TTL_MS,
  pairFailureCopy,
  pairStatusCopy,
  shouldRefresh,
} from '@bookkeeprr/logic';
import { Banner, Button, Card, Lead, Screen, TextField } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { usePairCode, type PairCode } from '@/api/hooks/usePairCode';
import {
  usePairCodeStatus,
  useRevokePairCode,
  type PairStatusReply,
} from '@/api/hooks/usePairCodeStatus';
import { useIsOnline } from '@/features/system/online';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { PairQr } from '@/features/settings/PairQr';
import { PairCountdown } from '@/features/settings/PairCountdown';
import * as SecureStore from '@/lib/secure-storage';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';

// The last edited server URL, remembered per signed-in server so switching
// accounts never reuses another server's address.
const SERVER_URL_KEY = 'bookkeeprr.pair-server-url.v1';
const MINT_ERROR = 'Could not create a sign-in code.';
/**
 * How long "scanned" may last before the screen gives up on the other device.
 * The exchange is one request, so this only ends an abandoned sign-in.
 */
export const SCANNED_TIMEOUT_MS = PAIR_CODE_TTL_MS;

type StoredUrl = { for: string; url: string };

/** The code's state on screen (the web dialog's `PairPhase` names). */
type PairPhase = 'waiting' | 'scanned' | 'done' | 'failed' | 'expired';
/** Who the other device is, when the server knows its name. */
const OTHER_DEVICE = 'the other device';

async function loadStoredUrl(credsUrl: string): Promise<string | null> {
  try {
    const raw = await SecureStore.getItemAsync(SERVER_URL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredUrl>;
    if (parsed.for !== credsUrl || typeof parsed.url !== 'string') return null;
    return normalizeServerUrl(parsed.url) === null ? null : parsed.url;
  } catch {
    return null;
  }
}

export default function MobPairDevice() {
  const t = useTokens();
  const navigation = useNavigation();
  const { state } = useAuth();
  const online = useIsOnline();
  const { mint } = usePairCode();

  const authed = state.status === 'authenticated';
  const credsUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';

  const [serverUrl, setServerUrl] = useState(credsUrl);
  const [pairing, setPairing] = useState<PairCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [phase, setPhase] = useState<PairPhase>('waiting');
  const [device, setDevice] = useState<string | null>(null);
  const [failReason, setFailReason] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const revoke = useRevokePairCode();

  // Refs the interval reads, so the timer does not restart on every render.
  const pairingRef = useRef<PairCode | null>(null);
  const errorRef = useRef<string | null>(null);
  const phaseRef = useRef<PairPhase>('waiting');
  const renewalsRef = useRef(0);
  const mintingRef = useRef(false);
  const onlineRef = useRef(online);
  const mintRef = useRef(mint);
  const revokeRef = useRef(revoke);
  const focusedRef = useRef(false);
  const backgroundRef = useRef(AppState.currentState === 'background');
  const scannedAtRef = useRef<number | null>(null);
  const editedRef = useRef(false);
  useEffect(() => {
    mintRef.current = mint;
    onlineRef.current = online;
    revokeRef.current = revoke;
  });

  const enterPhase = useCallback((next: PairPhase) => {
    if (next === 'scanned' && phaseRef.current !== 'scanned') scannedAtRef.current = Date.now();
    phaseRef.current = next;
    setPhase(next);
  }, []);

  // Seed the URL field: a remembered edit for this server, else the server
  // this app is signed in to (both come from secure storage).
  useEffect(() => {
    if (!credsUrl) return;
    let cancelled = false;
    void loadStoredUrl(credsUrl).then((stored) => {
      if (cancelled || editedRef.current) return;
      setServerUrl(stored ?? credsUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [credsUrl]);

  // Mint a code, revoking the one on screen (`replaces`). One request at a
  // time. `auto` is a renewal near expiry and counts toward the cap; `user`
  // is the user asking for a new code (or a new visit), which starts the
  // count again; `resume` (back online) leaves the count alone.
  const requestMint = useCallback(
    (kind: 'auto' | 'user' | 'resume' = 'user') => {
      if (mintingRef.current || !onlineRef.current) return;
      mintingRef.current = true;
      if (kind === 'auto') renewalsRef.current += 1;
      else if (kind === 'user') renewalsRef.current = 0;
      mintRef.current(pairingRef.current?.code ?? null, {
        onSuccess: (next) => {
          mintingRef.current = false;
          // The user left (or backgrounded the app) while this was in flight:
          // nobody will see or revoke this code, so revoke it now.
          if (!focusedRef.current || backgroundRef.current) {
            revokeRef.current(next.code);
            return;
          }
          pairingRef.current = next;
          errorRef.current = null;
          setPairing(next);
          setError(null);
          setDevice(null);
          setFailReason(null);
          enterPhase('waiting');
          setNowMs(Date.now());
        },
        onError: () => {
          mintingRef.current = false;
          errorRef.current = MINT_ERROR;
          setError(MINT_ERROR);
        },
      });
    },
    [enterPhase],
  );
  const newCode = useCallback(() => requestMint('user'), [requestMint]);

  // Stop showing the code: revoke it while it is still waiting (scanned, done,
  // failed and expired codes can't be redeemed again), then forget it, so
  // coming back mints a fresh one.
  const dropCode = useCallback(() => {
    const live = pairingRef.current;
    if (live !== null && phaseRef.current === 'waiting') revokeRef.current(live.code);
    pairingRef.current = null;
    setPairing(null);
    enterPhase('waiting');
  }, [enterPhase]);
  const dropCodeRef = useRef(dropCode);
  useEffect(() => {
    dropCodeRef.current = dropCode;
  });
  // Unmount: same as leaving. A mint still in flight then finds the screen
  // gone and revokes its code (usePairCode delivers it after unmount).
  useEffect(
    () => () => {
      focusedRef.current = false;
      dropCodeRef.current();
    },
    [],
  );

  // Backgrounding the app while a code waits revokes it; coming back to the
  // focused screen mints a fresh one. Folding or unfolding is neither.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const active = next === 'active';
      backgroundRef.current = next === 'background';
      setForeground(active);
      if (next === 'background') dropCodeRef.current();
      else if (
        active &&
        focusedRef.current &&
        pairingRef.current === null &&
        errorRef.current === null
      ) {
        requestMint();
      }
    });
    return () => sub.remove();
  }, [requestMint]);

  // Mint on focus when there is no live code (first open, or back after
  // leaving), then tick once a second while focused. A waiting code is renewed
  // near expiry at most MAX_PAIR_AUTO_RENEWALS times per visit; after that it
  // runs out and reads expired. A scanned code that never finishes reads
  // expired after SCANNED_TIMEOUT_MS. The cleanup stops the timer and drops
  // (revokes) the code on blur and unmount. A failed mint pauses auto-renew so
  // a broken server is not hammered; "Try again" resumes it.
  //
  // Connectivity is read from a ref, not a dependency: going offline and back
  // must not drop a scanned code mid sign-in or reset the renewal count.
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      setFocused(true);
      if (!authed) {
        return () => {
          focusedRef.current = false;
          setFocused(false);
        };
      }
      const current = pairingRef.current;
      if (current === null || shouldRefresh(current.expiresAtMs, Date.now())) requestMint('user');
      setNowMs(Date.now());
      const id = setInterval(() => {
        const now = Date.now();
        setNowMs(now);
        const live = pairingRef.current;
        if (live === null || errorRef.current !== null) return;
        if (phaseRef.current === 'scanned') {
          const at = scannedAtRef.current;
          if (at !== null && now - at >= SCANNED_TIMEOUT_MS) enterPhase('expired');
          return;
        }
        if (phaseRef.current !== 'waiting' || !onlineRef.current) return;
        if (!shouldRefresh(live.expiresAtMs, now)) return;
        if (renewalsRef.current < MAX_PAIR_AUTO_RENEWALS) requestMint('auto');
        else if (live.expiresAtMs <= now) enterPhase('expired');
      }, 1000);
      return () => {
        clearInterval(id);
        focusedRef.current = false;
        setFocused(false);
        dropCodeRef.current();
      };
    }, [authed, requestMint, enterPhase]),
  );

  // Back online with no code on screen (the visit started offline): mint one
  // without resetting this visit's renewal count.
  useEffect(() => {
    if (
      online &&
      authed &&
      focusedRef.current &&
      pairingRef.current === null &&
      errorRef.current === null
    ) {
      requestMint('resume');
    }
  }, [online, authed, requestMint]);

  // Follow the code on screen while it can still change.
  const onStatus = useCallback(
    (code: string, reply: PairStatusReply) => {
      if (pairingRef.current?.code !== code) return; // an answer for an old code
      const from = phaseRef.current;
      if (reply.device) setDevice(reply.device);
      if (reply.status === 'scanned' && from === 'waiting') enterPhase('scanned');
      else if (reply.status === 'done') enterPhase('done');
      else if (reply.status === 'failed') {
        setFailReason(reply.reason ?? 'error');
        enterPhase('failed');
      } else if (reply.status === 'expired' && (from === 'waiting' || from === 'scanned')) {
        // Gone early on the server (say, "Sign out everywhere"), or a scan
        // whose sign-in never finished and was forgotten there.
        enterPhase('expired');
      }
    },
    [enterPhase],
  );
  usePairCodeStatus({
    code: pairing?.code ?? null,
    active:
      focused &&
      foreground &&
      online &&
      authed &&
      error === null &&
      (phase === 'waiting' || phase === 'scanned'),
    onStatus,
  });

  // The edited URL is persisted on blur (and on leaving the screen), not on
  // every keystroke. Only values that normalize are stored, so a half-typed
  // address is never restored next time.
  const pendingUrlRef = useRef<string | null>(null);
  const persistUrl = useCallback(() => {
    const value = pendingUrlRef.current;
    pendingUrlRef.current = null;
    if (value === null || !credsUrl || normalizeServerUrl(value) === null) return;
    const stored: StoredUrl = { for: credsUrl, url: value };
    SecureStore.setItemAsync(SERVER_URL_KEY, JSON.stringify(stored)).catch(() => undefined);
  }, [credsUrl]);
  const persistUrlRef = useRef(persistUrl);
  useEffect(() => {
    persistUrlRef.current = persistUrl;
  });
  useEffect(() => () => persistUrlRef.current(), []);

  function onUrlChange(value: string) {
    editedRef.current = true;
    pendingUrlRef.current = value;
    setServerUrl(value);
  }

  const normalized = normalizeServerUrl(serverUrl);
  const invalidUrl = serverUrl.trim().length > 0 && normalized === null;
  const remainingMs = pairing === null ? 0 : pairing.expiresAtMs - nowMs;
  // No QR for a failed mint, a dead code or one that was already used: a
  // stale code must not look scannable.
  const qrValue =
    error === null &&
    phase === 'waiting' &&
    pairing !== null &&
    normalized !== null &&
    remainingMs > 0
      ? buildPairLink(normalized, pairing.code)
      : null;
  const who = device ?? OTHER_DEVICE;
  const showStatus = error === null && pairing !== null && phase !== 'waiting';
  const placeholder = invalidUrl ? 'invalid url' : error !== null ? 'no code' : 'loading';

  return (
    <Screen
      testID="screen-mob-pair-device"
      title="Sign in another device"
      back={{ label: 'Devices', onPress: () => navigation.goBack() }}
    >
      <Lead>On the other device, open bookkeeprr and tap Scan QR code.</Lead>

      <View style={{ marginTop: 16, gap: 16 }}>
        {!online ? (
          <SettingsOfflineState />
        ) : (
          <Card testID="pair-card" gap={16}>
            <View style={{ alignItems: 'center' }}>
              {showStatus ? (
                <PairStatusCard phase={phase} who={who} />
              ) : (
                <PairQr
                  value={qrValue}
                  placeholder={placeholder}
                  placeholderTone={invalidUrl ? 'warn' : 'muted'}
                />
              )}
            </View>

            <TextField
              label="Server address"
              testID="pair-server-url"
              value={serverUrl}
              onChangeText={onUrlChange}
              onBlur={persistUrl}
              keyboardType="url"
              autoComplete="off"
              error={
                invalidUrl ? 'Enter a full address starting with http:// or https://' : undefined
              }
              helper="Edit this if the other device reaches the server at a different address."
            />

            {error !== null ? (
              <View style={{ gap: 10 }}>
                <Text style={[text.bodySm, { color: t.err }]}>{error}</Text>
                <Button
                  label="Try again"
                  variant="secondary"
                  testID="btn-pair-retry"
                  onPress={newCode}
                />
              </View>
            ) : showStatus ? (
              <PairStatusFooter
                phase={phase}
                who={who}
                failReason={failReason}
                onNewCode={newCode}
              />
            ) : pairing !== null ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <PairCountdown remainingMs={remainingMs} totalMs={PAIR_CODE_TTL_MS} />
                <Pressable
                  testID="btn-pair-regenerate"
                  onPress={newCode}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={[text.label, { color: t.primary }]}>Regenerate</Text>
                </Pressable>
              </View>
            ) : null}
          </Card>
        )}

        <Banner
          tone="warn"
          icon={TriangleAlert}
          title="Security notice"
          testID="pair-security-notice"
        >
          Anyone who scans this code signs in as you with full account access. Do not share this
          screen.
        </Banner>
      </View>
    </Screen>
  );
}

/** Fills the QR's place (same 200 square) once the code is no longer waiting. */
function PairStatusCard({ phase, who }: { phase: PairPhase; who: string }) {
  const t = useTokens();
  const headline =
    phase === 'scanned'
      ? pairStatusCopy.scanned(who)
      : phase === 'done'
        ? pairStatusCopy.done(who)
        : phase === 'failed'
          ? pairStatusCopy.failed
          : pairStatusCopy.expired;
  return (
    <View
      testID={`pair-status-${phase}`}
      accessibilityRole={phase === 'failed' ? 'alert' : 'summary'}
      accessibilityLiveRegion="polite"
      style={{
        width: 200,
        height: 200,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.sunken,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: 16,
      }}
    >
      {phase === 'scanned' ? <ActivityIndicator color={t.primary} /> : null}
      {phase === 'done' ? <CircleCheck size={28} color={t.ok} /> : null}
      {phase === 'failed' ? <TriangleAlert size={28} color={t.err} /> : null}
      <Text style={[text.label, { color: t.text, textAlign: 'center' }]}>{headline}</Text>
    </View>
  );
}

/** What to do next under the status card. */
function PairStatusFooter({
  phase,
  who,
  failReason,
  onNewCode,
}: {
  phase: PairPhase;
  who: string;
  failReason: string | null;
  onNewCode: () => void;
}) {
  const t = useTokens();
  if (phase === 'scanned') {
    return (
      <Text style={[text.bodySm, { color: t.textMuted }]}>
        {`${who.charAt(0).toUpperCase()}${who.slice(1)} scanned the code. Finishing sign-in there.`}
      </Text>
    );
  }
  if (phase === 'done') {
    return (
      <View style={{ gap: 10 }}>
        <Text style={[text.bodySm, { color: t.textMuted }]}>
          Signing out on that device ends its sign-in.
        </Text>
        <Button
          label="Sign in another device"
          variant="secondary"
          testID="btn-pair-another"
          onPress={onNewCode}
        />
      </View>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <Text
        testID={phase === 'failed' ? 'pair-fail-reason' : 'pair-expired-detail'}
        style={[text.bodySm, { color: phase === 'failed' ? t.err : t.textMuted }]}
      >
        {phase === 'failed'
          ? pairFailureCopy(failReason, OTHER_DEVICE)
          : pairStatusCopy.expiredDetail}
      </Text>
      <Button label="New code" variant="secondary" testID="btn-pair-new-code" onPress={onNewCode} />
    </View>
  );
}
