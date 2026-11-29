import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Clock, ExternalLink, Link2, ShieldAlert, X } from 'lucide-react-native';
import { Banner, useDeviceName, useDeviceNoun } from '@/components/kit';
import {
  PUBLIC_HTTP_MESSAGE,
  classifyServerUrl,
  hostOfUrl,
  isHomeNetworkHost,
} from '@bookkeeprr/logic';
import { UnencryptedNote } from '@/features/system/UnencryptedNote';
import { FieldBox } from '@/components/FieldBox';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useOnboarding } from '@/state/onboardingStore';
import { loadRecentServers, type RecentServer } from '@/lib/recent-urls';
import {
  isPlausibleServerUrl,
  needsFirstAdmin,
  normalizeServerUrl,
  probeTypedServer,
  type ProbeFailure,
} from '@/auth/native-sign-in';
import type { OnboardingStackParamList } from '@/navigation/types';
import { OfflineGate } from './Offline';
import { Chevron, ErrorBox, H1, hostOf, IconTile, InfoCard, OnbScreen } from './ui';
import { SETUP_GUIDE_URL } from './Welcome';
import { Actions, AsideCopy, OnbButton as Button, useOnb } from './tabletUi';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Signed in 2 days ago" / "Last used Oct 3" (recent server row). */
export function recentWhen(at: number | undefined, now: number): string | null {
  if (at === undefined) return null;
  const days = Math.floor((now - at) / 86_400_000);
  if (days <= 0) return 'Signed in today';
  if (days === 1) return 'Signed in yesterday';
  if (days < 7) return `Signed in ${days} days ago`;
  const d = new Date(at);
  return `Last used ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

type Probe =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'failed'; kind: ProbeFailure; message: string };

/** The reverse-proxy (https) section of the public deploy guide. */
export const REVERSE_PROXY_GUIDE_URL =
  'https://github.com/paulcsiki/bookkeeprr/blob/main/docs/deploy.md#reverse-proxy';

const FAILURE_TITLE: Record<Exclude<ProbeFailure, 'tls' | 'insecure'>, string> = {
  unreachable: "Can't reach that server",
  not_bookkeeprr: "That isn't a bookkeeprr server",
};
const failureBody = (
  kind: Exclude<ProbeFailure, 'tls' | 'insecure'>,
  device: string,
  url: string,
): string => {
  if (kind !== 'unreachable') {
    return "Something answered, but it isn't bookkeeprr. Check the address and port.";
  }
  const base = `Check the address and that ${device} is on the same network or VPN as the server.`;
  // iOS blocks home-network addresses until the Local Network permission is on.
  const host = hostOfUrl(url);
  return Platform.OS === 'ios' && host && isHomeNetworkHost(host)
    ? `${base} Also check that bookkeeprr is allowed in Settings > Privacy & Security > Local Network.`
    : base;
};

function ServerUrlForm() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const route = useRoute<RouteProp<OnboardingStackParamList, 'ServerUrl'>>();
  const t = useTokens();
  const { setServerUrl, setHandshake, setHttpsFailedFor, setRefusedServerUrl } = useOnboarding();
  const [url, setUrl] = useState(route.params?.initial ?? '');
  const [probe, setProbe] = useState<Probe>({ state: 'idle' });
  const [recent, setRecent] = useState<RecentServer[]>([]);
  const [focused, setFocused] = useState(false);
  const mounted = useRef(true);
  const { tablet, m3 } = useOnb();
  const deviceName = useDeviceName();
  const phoneCopy = useDeviceNoun();

  useEffect(() => {
    mounted.current = true;
    loadRecentServers()
      .then((r) => {
        if (mounted.current) setRecent(r);
      })
      .catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  const normalized = useMemo(() => normalizeServerUrl(url), [url]);
  const valid = isPlausibleServerUrl(normalized);
  const checking = probe.state === 'checking';
  const failed = probe.state === 'failed' ? probe.kind : null;
  const failedMessage = probe.state === 'failed' ? probe.message : '';

  // `input` is what was typed (or a recent server's URL): with no scheme, a
  // home-network address falls back to http when https fails on TLS (MP3-2).
  const connect = async (input: string = url) => {
    if (!isPlausibleServerUrl(normalizeServerUrl(input)) || checking) return;
    setProbe({ state: 'checking' });
    const { result, url: target, httpsFailed } = await probeTypedServer(input);
    if (!mounted.current) return;
    if (!result.ok) {
      setProbe({ state: 'failed', kind: result.kind, message: result.message });
      // The certificate review needs to know which server it is about.
      if (result.kind === 'tls') setServerUrl(target);
      return;
    }
    setProbe({ state: 'idle' });
    setServerUrl(target);
    setHttpsFailedFor(httpsFailed ? target : null);
    setRefusedServerUrl(null);
    setHandshake(result.info);
    if (needsFirstAdmin(result.info)) navigation.navigate('NotSetUp');
    else navigation.navigate('SignIn');
  };

  const hint =
    normalized && url.trim() && !/^https?:\/\//i.test(url.trim()) ? (
      <Text style={[text.bodySm, { fontSize: 13, color: t.textMuted }]}>
        We&apos;ll use{' '}
        <Text
          testID="server-url-normalized"
          style={{ fontFamily: fonts.mono.regular, color: t.text }}
        >
          {normalized}
        </Text>
      </Text>
    ) : (
      <Text style={[text.bodySm, { fontSize: 13, color: t.textMuted }]}>
        Include the port if you use one, like :8787.
      </Text>
    );

  const invalidField = !!failed && failed !== 'tls';
  const unencrypted = valid && classifyServerUrl(normalized) === 'home-http';
  const action = (
    <Actions>
      <Button
        testID="btn-connect"
        label={checking ? 'Checking server' : 'Continue'}
        size="lg"
        loading={checking}
        disabled={!valid}
        onPress={() => {
          void connect();
        }}
      />
    </Actions>
  );

  return (
    <OnbScreen
      testID="screen-server-url"
      onBack={() => navigation.goBack()}
      step={1}
      total={2}
      title={m3 ? 'Connect' : undefined}
      // Tablet: the action sits right under the field (the keyboard never hides it).
      footer={tablet ? undefined : action}
      aside={
        <AsideCopy>
          {`bookkeeprr runs on your own computer or NAS. ${deviceName.replace('this', 'Your')} connects to it over your home network or a VPN, the same way a browser does.`}
        </AsideCopy>
      }
    >
      <H1 sub="Enter the address you use to open bookkeeprr in a browser.">
        Connect to your server
      </H1>
      <View style={{ gap: 20 }}>
        {failed === 'unreachable' || failed === 'not_bookkeeprr' ? (
          <ErrorBox testID="err-msg" title={FAILURE_TITLE[failed]}>
            {failureBody(failed, phoneCopy, normalized)}
          </ErrorBox>
        ) : null}
        {failed === 'insecure' && failedMessage !== PUBLIC_HTTP_MESSAGE ? (
          // An address a URL parser would rewrite (MP3-3): refused, not classified.
          <ErrorBox testID="err-insecure" title={failedMessage}>
            {`Use only letters, digits, dots and dashes in the host name, like nas.local:8787 or 192.168.1.10:8787.`}
          </ErrorBox>
        ) : null}
        {failed === 'insecure' && failedMessage === PUBLIC_HTTP_MESSAGE ? (
          <ErrorBox testID="err-insecure" title={PUBLIC_HTTP_MESSAGE}>
            {`This address isn't on your home network, so the app won't send your password over plain http. Put bookkeeprr behind a reverse proxy with https, or use its home-network address.`}
          </ErrorBox>
        ) : null}
        {failed === 'insecure' && failedMessage === PUBLIC_HTTP_MESSAGE ? (
          <Pressable
            testID="btn-https-guide"
            accessibilityRole="link"
            onPress={() => void Linking.openURL(REVERSE_PROXY_GUIDE_URL)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}
          >
            <ExternalLink size={14} color={t.primary} />
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
              How to set up https
            </Text>
          </Pressable>
        ) : null}
        {failed === 'tls' ? (
          <View testID="ssl-warning" style={{ gap: 10 }}>
            <Banner tone="warn" icon={ShieldAlert} title="Self-signed certificate">
              This server&apos;s certificate isn&apos;t trusted by your device, so the app
              can&apos;t connect to it yet.
            </Banner>
            <Button
              testID="btn-trust-cert"
              label="How to fix this"
              variant="secondary"
              onPress={() => navigation.navigate('TrustCert')}
            />
          </View>
        ) : null}

        <View style={{ gap: m3 ? 0 : 8 }}>
          {m3 ? null : (
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
              Server address
            </Text>
          )}
          <FieldBox outlined={m3} label="Server address" focused={focused} invalid={invalidField}>
            <Link2 size={18} color={t.textMuted} style={{ marginRight: 12 }} />
            <TextInput
              disableFullscreenUI
              testID="input-server-url"
              accessibilityLabel="Server address"
              value={url}
              onChangeText={(v) => {
                setUrl(v);
                setProbe({ state: 'idle' });
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              autoFocus={!route.params?.initial}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              keyboardType="url"
              textContentType="URL"
              returnKeyType="go"
              onSubmitEditing={() => {
                void connect();
              }}
              placeholder="bookkeeprr.example.com"
              placeholderTextColor={t.textMuted}
              selectionColor={t.primary}
              style={{
                flex: 1,
                height: '100%',
                color: t.text,
                fontFamily: url ? fonts.mono.regular : fonts.sans.regular,
                fontSize: 15,
              }}
            />
            {url ? (
              <Pressable
                testID="btn-clear-url"
                accessibilityRole="button"
                accessibilityLabel="Clear"
                onPress={() => {
                  setUrl('');
                  setProbe({ state: 'idle' });
                }}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={16} color={t.textMuted} />
              </Pressable>
            ) : null}
          </FieldBox>
          <View style={m3 ? { marginTop: 4, paddingHorizontal: 16 } : undefined}>{hint}</View>
        </View>
        {unencrypted && failed !== 'insecure' ? <UnencryptedNote /> : null}
        {tablet ? action : null}

        {recent.length > 0 ? (
          <View testID="recent-urls-list">
            <Text style={[text.eyebrow, { color: t.textMuted, marginBottom: 10 }]}>
              Recent servers
            </Text>
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.elevated,
                overflow: 'hidden',
              }}
            >
              {recent.slice(0, 3).map((r, idx) => {
                const when = recentWhen(r.at, Date.now());
                const sub = [r.user, when].filter(Boolean).join(' · ');
                return (
                  <Pressable
                    key={r.url}
                    testID={`recent-url-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Connect to ${hostOf(r.url)}`}
                    onPress={() => {
                      setUrl(r.url);
                      void connect(r.url);
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      minHeight: 60,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: t.border,
                      backgroundColor: pressed ? t.hover : t.elevated,
                    })}
                  >
                    <IconTile icon={Clock} muted />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={{ fontFamily: fonts.mono.regular, fontSize: 13.5, color: t.text }}
                      >
                        {hostOf(r.url)}
                      </Text>
                      {sub ? (
                        <Text
                          numberOfLines={1}
                          style={[text.rowSub, { color: t.textMuted, marginTop: 2 }]}
                        >
                          {sub}
                        </Text>
                      ) : null}
                    </View>
                    <Chevron />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <InfoCard
          testID="server-url-no-server"
          dashed
          title="Don't have a server yet?"
          desc="Install guide at bookkeeprr.com"
          trailing={<ExternalLink size={16} color={t.textMuted} />}
          onPress={() => {
            void Linking.openURL(SETUP_GUIDE_URL);
          }}
        />
      </View>
    </OnbScreen>
  );
}

export default function ServerUrl() {
  const navigation = useNavigation();
  return (
    <OfflineGate onBack={() => navigation.goBack()}>
      <ServerUrlForm />
    </OfflineGate>
  );
}
