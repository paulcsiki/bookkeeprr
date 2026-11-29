import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OwnWindowInsets, useNativeModalSidePadding } from '@/components/SideInsets';
import { useNavigation } from '@react-navigation/native';
import { ShieldAlert, X } from 'lucide-react-native';
import { Glass, badgeColors } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useOnboarding } from '@/state/onboardingStore';
import { GUTTER, hostOf } from './ui';
import { Actions, OnbButton as Button, useOnb } from './tabletUi';

/**
 * "Self-signed certificate" explainer, presented modally from the server step
 * and the QR scanner when the server's TLS certificate isn't trusted.
 *
 * The app can't pin a certificate yet (that needs a native TLS delegate /
 * OkHttp CertificatePinner), so there is no "Trust" action and no fingerprint:
 * offering either would claim a check that never happens. The screen says
 * honestly what works instead.
 */
export default function TrustCert() {
  // A native iOS modal: measure its own insets (see OwnWindowInsets).
  return (
    <OwnWindowInsets>
      <TrustCertBody />
    </OwnWindowInsets>
  );
}

function TrustCertBody() {
  const navigation = useNavigation();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const side = useNativeModalSidePadding();
  const { serverUrl } = useOnboarding();
  const warn = badgeColors(t, 'warn');
  const { tablet, android } = useOnb();

  const close = () => navigation.goBack();
  const copy = (
    <Text
      testID="cert-explainer"
      style={[text.body, { fontSize: 14.5, lineHeight: 23, marginTop: 8, color: t.textMuted }]}
    >
      <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>
        {serverUrl ? hostOf(serverUrl) : 'This server'}
      </Text>{' '}
      uses a certificate your device doesn&apos;t trust, and the app can&apos;t connect to servers
      with self-signed certificates yet.
    </Text>
  );
  const remedies = (
    <View
      style={{
        marginTop: 16,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.sunken,
        gap: 8,
      }}
    >
      <Text style={[text.eyebrow, { fontSize: 10.5, color: t.textMuted }]}>What works</Text>
      <Text style={[text.bodySm, { color: t.text, lineHeight: 20 }]}>
        Use a certificate from a trusted authority, for example through your reverse proxy.
      </Text>
      <Text style={[text.bodySm, { color: t.text, lineHeight: 20 }]}>
        Or install your own certificate authority on your device, then try again.
      </Text>
    </View>
  );

  // Android tablet: a centred M3 dialog over a scrim (the route is a transparent modal).
  if (tablet && android) {
    return (
      <View
        testID="screen-trust-cert"
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}
      >
        <Pressable
          testID="trust-cert-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => navigation.goBack()}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: t.scrim,
          }}
        />
        <View
          style={{
            width: '100%',
            minWidth: 280,
            maxWidth: 560,
            borderRadius: 28,
            padding: 24,
            backgroundColor: t.elevated2,
          }}
        >
          <View style={{ alignItems: 'center' }}>
            <ShieldAlert size={24} color={t.warn} />
            <Text
              accessibilityRole="header"
              style={{
                marginTop: 16,
                fontFamily: fonts.sans.regular,
                fontSize: 24,
                lineHeight: 30,
                color: t.text,
                textAlign: 'center',
              }}
            >
              Can&apos;t connect securely
            </Text>
          </View>
          {copy}
          {remedies}
          <Actions style={{ marginTop: 24 }}>
            <Button testID="btn-cancel" label="Got it" variant="link" onPress={close} />
          </Actions>
        </View>
      </View>
    );
  }

  // iPad: the native modal is a form sheet card; the content sits in a 540px column.
  if (tablet) {
    return (
      <View
        testID="screen-trust-cert"
        style={{ flex: 1, backgroundColor: t.surface, alignItems: 'center' }}
      >
        <View
          style={{ width: '100%', maxWidth: 540, padding: 24, paddingBottom: insets.bottom + 24 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 44 }} />
            <Text
              accessibilityRole="header"
              style={[text.barTitle, { flex: 1, textAlign: 'center', color: t.text }]}
            >
              Self-signed certificate
            </Text>
            <Pressable
              testID="btn-trust-close"
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={() => navigation.goBack()}
              style={{ width: 44, alignItems: 'flex-end' }}
            >
              <Glass
                radius={18}
                shadow={false}
                style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={18} color={t.text} />
              </Glass>
            </Pressable>
          </View>
          <View style={{ marginTop: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: warn.bg,
              }}
            >
              <ShieldAlert size={24} color={warn.fg} />
            </View>
            <Text
              style={{ flex: 1, fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}
            >
              Can&apos;t connect securely
            </Text>
          </View>
          {copy}
          {remedies}
          <Actions style={{ marginTop: 24 }}>
            <Button testID="btn-cancel" label="Got it" size="lg" onPress={close} />
          </Actions>
        </View>
      </View>
    );
  }

  return (
    <View
      testID="screen-trust-cert"
      style={{
        flex: 1,
        backgroundColor: t.surface,
        paddingHorizontal: GUTTER,
        paddingTop: 28,
        paddingBottom: insets.bottom + 16,
        // iOS shows this as a native modal outside the app's side padding.
        ...(side.paddingLeft ? { paddingLeft: GUTTER + Number(side.paddingLeft) } : null),
        ...(side.paddingRight ? { paddingRight: GUTTER + Number(side.paddingRight) } : null),
      }}
    >
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: warn.bg,
        }}
      >
        <ShieldAlert size={24} color={warn.fg} />
      </View>
      <Text
        accessibilityRole="header"
        style={{ marginTop: 16, fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}
      >
        Can&apos;t connect securely
      </Text>
      {copy}
      {remedies}
      <View style={{ flex: 1 }} />
      <View style={{ gap: 10 }}>
        <Button testID="btn-cancel" label="Got it" size="lg" onPress={close} />
      </View>
    </View>
  );
}
