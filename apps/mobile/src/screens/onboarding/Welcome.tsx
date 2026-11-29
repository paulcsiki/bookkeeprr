import { Linking, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Clock, ExternalLink, Globe, QrCode, Server } from 'lucide-react-native';
import { Banner, TypePill, useDeviceName } from '@/components/kit';
import { CoverBand } from '@/components/CoverBand';
import { LogoMark } from '@/components/Logo';
import { useFoldPosture } from '@/responsive/useFoldPosture';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import type { OnboardingStackParamList } from '@/navigation/types';
import { useOnboarding } from '@/state/onboardingStore';
import { GUTTER, InfoCard } from './ui';
import { CoverWall, Lockup, OnbButton as Button, useOnb } from './tabletUi';

export const SETUP_GUIDE_URL = 'https://www.bookkeeprr.com';
const TYPES: ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];

/** Top-down fade from the cover wall into the page (mock CoverWall `fade="bottom"`). */
function WallFade({ color }: { color: string }) {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <LinearGradient id="wallfade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0.1} />
          <Stop offset="0.34" stopColor={color} stopOpacity={0.7} />
          <Stop offset="0.5" stopColor={color} stopOpacity={1} />
          <Stop offset="1" stopColor={color} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#wallfade)" />
    </Svg>
  );
}

/**
 * Opens the address screen, prefilled with a saved server the launch re-check
 * just refused (so the user can fix it instead of retyping it).
 */
function useOpenServerUrl(): () => void {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const refused = useOnboarding((s) => s.refusedServerUrl);
  return () =>
    refused
      ? navigation.navigate('ServerUrl', { initial: refused })
      : navigation.navigate('ServerUrl');
}

/**
 * The last sign-in reached the end of its lifetime (single sign-on phones are
 * signed in for 7 days at most): ask for a new code instead of a bare Welcome.
 */
function SessionEndedNotice({ style }: { style: ViewStyle }) {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const ended = useOnboarding((s) => s.sessionEndedFor);
  if (ended === null) return null;
  return (
    <View style={style}>
      <Banner
        testID="welcome-session-ended"
        tone="info"
        icon={Clock}
        title="Your sign-in expired"
        action={{ label: 'Scan a new code', onPress: () => navigation.navigate('Scanner') }}
      >
        {`Scan a new code from the web app (${ended.replace(/^https?:\/\//, '')}) to sign in again.`}
      </Banner>
    </View>
  );
}

/** The server card under the actions (Welcome, both layouts). */
function ServerHelp() {
  const t = useTokens();
  return (
    <InfoCard
      testID="welcome-server-help"
      icon={Server}
      title="You'll need a bookkeeprr server"
      accessibilityLabel="You'll need a bookkeeprr server. Open the setup guide at bookkeeprr.com"
      desc={
        <Text style={[text.bodySm, { fontSize: 13, lineHeight: 17, color: t.textMuted }]}>
          This app connects to bookkeeprr running on your own computer or NAS. Don&apos;t have one
          yet? Setup guide at{' '}
          <Text style={{ fontFamily: fonts.sans.medium, color: t.primary }}>bookkeeprr.com</Text>
        </Text>
      }
      trailing={<ExternalLink size={16} color={t.textMuted} />}
      onPress={() => {
        void Linking.openURL(SETUP_GUIDE_URL);
      }}
    />
  );
}

/**
 * Tablet welcome (MagicPath "Tablet - Onboarding & sign-in"): the cover wall
 * runs full bleed and fades from the leading edge (landscape) or the bottom
 * (portrait), with the pitch in a 620px column.
 */
function TabletWelcome() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const openServerUrl = useOpenServerUrl();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { twoPane, splitAtFold, android } = useOnb();
  const fold = useFoldPosture();
  const device = useDeviceName().replace('this', 'your');
  // Unfolded: the pitch is the right half, starting at the fold line (past the
  // hinge gap); 32px leading / 28px trailing padding, 40px headline.
  const half = twoPane && splitAtFold;
  const halfLeft = half && fold.lineX !== null ? fold.lineX + fold.hingeGap / 2 : null;
  return (
    <View testID="screen-welcome" style={{ flex: 1, backgroundColor: t.bg }}>
      <CoverWall variant="welcome" />
      <View
        testID={half ? 'welcome-pitch-half' : undefined}
        style={
          half
            ? {
                flex: 1,
                ...(halfLeft !== null
                  ? { marginLeft: halfLeft }
                  : { width: '50%', alignSelf: 'flex-end' }),
                justifyContent: 'center',
                paddingLeft: 32,
                paddingRight: 28,
                paddingTop: insets.top,
              }
            : {
                flex: 1,
                width: '100%',
                maxWidth: 620 + (twoPane ? 128 : 80),
                justifyContent: twoPane ? 'center' : 'flex-end',
                paddingHorizontal: twoPane ? 64 : 40,
                paddingTop: insets.top,
                paddingBottom: twoPane ? 0 : insets.bottom + 40,
              }
        }
      >
        <Lockup size={44} />
        <Text
          accessibilityRole="header"
          style={{
            marginTop: 28,
            fontFamily: android ? fonts.display.medium : fonts.display.semibold,
            fontSize: splitAtFold ? 40 : 52,
            lineHeight: splitAtFold ? 42 : 53,
            letterSpacing: splitAtFold ? -1.2 : -1.5,
            color: t.text,
          }}
        >
          Your library,{'\n'}on a bigger page.
        </Text>
        <Text
          style={[
            text.body,
            { maxWidth: 460, fontSize: 17, lineHeight: 27, marginTop: 16, color: t.textMuted },
          ]}
        >
          {`Read, listen and manage your self-hosted collection on ${device}, with progress synced and downloads for offline.`}
        </Text>
        <View style={{ marginTop: 24, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TYPES.map((ty) => (
            <TypePill key={ty} type={ty} />
          ))}
        </View>
        <SessionEndedNotice style={{ marginTop: 24, maxWidth: 520 }} />
        <View style={{ marginTop: 36, flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Button
            testID="btn-scan-qr"
            label="Scan QR code"
            icon={QrCode}
            size="lg"
            onPress={() => navigation.navigate('Scanner')}
          />
          <Button
            testID="btn-get-started"
            label="Enter server address"
            icon={Globe}
            size="lg"
            variant="secondary"
            onPress={openServerUrl}
          />
        </View>
        <View style={{ marginTop: 24, maxWidth: 520 }}>
          <ServerHelp />
        </View>
      </View>
    </View>
  );
}

export default function Welcome() {
  const { tablet } = useOnb();
  return tablet ? <TabletWelcome /> : <PhoneWelcome />;
}

function PhoneWelcome() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const openServerUrl = useOpenServerUrl();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  return (
    <View testID="screen-welcome" style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <CoverBand rotation={-12} opacity={1} />
        <WallFade color={t.bg} />
      </View>
      {/* Scrolls when the column is taller than the window (a phone turned
          sideways); still bottom-aligned when it fits. */}
      <ScrollView
        testID="welcome-scroll"
        style={{ flex: 1 }}
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'flex-end',
          paddingHorizontal: GUTTER + 4,
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <LogoMark size={40} />
          <Text
            style={{
              fontFamily: fonts.display.semibold,
              fontSize: 30,
              letterSpacing: -0.9,
              color: t.text,
            }}
          >
            bookkeep<Text style={{ color: t.primary }}>rr</Text>
          </Text>
        </View>
        <Text
          accessibilityRole="header"
          style={{
            marginTop: 20,
            fontFamily: fonts.display.semibold,
            fontSize: 34,
            lineHeight: 36,
            letterSpacing: -0.85,
            color: t.text,
          }}
        >
          Your library,{'\n'}in your pocket.
        </Text>
        <Text
          style={[text.body, { fontSize: 15.5, lineHeight: 24, marginTop: 12, color: t.textMuted }]}
        >
          Read, listen and manage your self-hosted collection, with progress synced and downloads
          for offline.
        </Text>
        <View style={{ marginTop: 20, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {TYPES.map((ty) => (
            <TypePill key={ty} type={ty} />
          ))}
        </View>
        <SessionEndedNotice style={{ marginTop: 20 }} />
        <View style={{ marginTop: 28, gap: 10 }}>
          <Button
            testID="btn-scan-qr"
            label="Scan QR code"
            icon={QrCode}
            size="lg"
            onPress={() => navigation.navigate('Scanner')}
          />
          <Button
            testID="btn-get-started"
            label="Enter server address"
            icon={Globe}
            size="lg"
            variant="secondary"
            onPress={openServerUrl}
          />
        </View>
        <View style={{ marginTop: 16 }}>
          <ServerHelp />
        </View>
      </ScrollView>
    </View>
  );
}
