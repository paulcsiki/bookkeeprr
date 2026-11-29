import { useCallback } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { ArrowRight, Check, Lock, LockOpen, Palette } from 'lucide-react-native';
import { Avatar, Badge, badgeColors, useDeviceNoun } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { useMe } from '@/api/hooks';
import { useOnboarding } from '@/state/onboardingStore';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import type { RootStackParamList } from '@/navigation/types';
import { Chevron, GUTTER, hostOf, InfoCard, OnbScreen } from './ui';
import { Actions, AsideCopy, OnbButton as Button, useOnb } from './tabletUi';

/** "You're in" (mock `Connected`). No auto-advance: the user opens the library. */
export default function Connected() {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { state } = useAuth();
  const { via, account } = useOnboarding();
  const me = useMe();
  const ok = badgeColors(t, 'ok');
  const { tablet, android } = useOnb();
  const device = useDeviceNoun();

  const goToLibrary = useCallback(() => {
    navigation.reset({
      index: 0,
      routes: [
        {
          name: 'App',
          state: { routes: [{ name: 'Library', state: { routes: [{ name: 'LibraryHome' }] } }] },
        },
      ],
    });
  }, [navigation]);

  const goToAppearance = useCallback(() => {
    navigation.reset({
      index: 0,
      routes: [
        {
          name: 'App',
          state: {
            routes: [
              {
                name: 'Settings',
                state: { index: 1, routes: [{ name: 'SettingsHome' }, { name: 'Appearance' }] },
              },
            ],
          },
        },
      ],
    });
  }, [navigation]);

  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const secure = /^https:\/\//i.test(serverUrl);
  // Real identity once /me resolves: display name, else the account the user
  // typed, else the username.
  const name = me.data?.displayName?.trim() || account || me.data?.username || 'You';
  const email = me.data?.email ?? account ?? undefined;

  const hero = (
    <View style={{ alignItems: 'center' }}>
      <View
        style={{
          width: tablet ? 80 : 72,
          height: tablet ? 80 : 72,
          borderRadius: 40,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: ok.bg,
        }}
      >
        <Check size={tablet ? 40 : 36} color={ok.fg} strokeWidth={3} />
      </View>
      <Text
        accessibilityRole="header"
        style={{
          marginTop: tablet ? 24 : 20,
          fontFamily: tablet && android ? fonts.display.medium : fonts.display.semibold,
          fontSize: tablet ? 36 : 30,
          letterSpacing: tablet ? -0.72 : -0.6,
          color: t.text,
        }}
      >
        You&apos;re in
      </Text>
      <Text
        style={[
          text.body,
          { fontSize: tablet ? 16 : 15.5, marginTop: 8, color: t.textMuted, textAlign: 'center' },
        ]}
      >
        {via === 'qr'
          ? `${device[0]!.toUpperCase()}${device.slice(1)} is now linked to your server.`
          : `Your library is ready on ${device}.`}
      </Text>
    </View>
  );
  const account_ = (
    <View
      testID="connected-account"
      style={{
        marginTop: tablet ? 36 : 32,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: tablet ? 16 : 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.elevated,
      }}
    >
      <Avatar email={email ?? ''} name={name} size={tablet ? 44 : 40} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
        >
          {name}
        </Text>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
        >
          {hostOf(serverUrl)}
        </Text>
      </View>
      {!serverUrl ? null : secure ? (
        <Badge tone="ok" icon={Lock} testID="connected-secure">
          Secure
        </Badge>
      ) : (
        <Badge tone="warn" icon={LockOpen} testID="connected-insecure">
          HTTP
        </Badge>
      )}
    </View>
  );
  const makeItYours = (
    <InfoCard
      testID="btn-make-it-yours"
      icon={Palette}
      title="Make it yours"
      desc="Accent, light or dark, reader themes."
      trailing={<Chevron />}
      onPress={goToAppearance}
    />
  );
  const openLibrary = (
    <Button
      testID="btn-go-library"
      label="Open my library"
      icon={ArrowRight}
      size="lg"
      onPress={goToLibrary}
    />
  );

  if (tablet) {
    return (
      <OnbScreen
        testID="screen-connected"
        center
        aside={
          <AsideCopy>
            {`Progress, bookmarks and downloads now sync between ${device} and every other device signed in to your server.`}
          </AsideCopy>
        }
        footer={<Actions>{openLibrary}</Actions>}
      >
        {hero}
        {account_}
        <View style={{ marginTop: 12 }}>{makeItYours}</View>
      </OnbScreen>
    );
  }

  return (
    <View testID="screen-connected" style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flex: 1, paddingTop: insets.top, paddingHorizontal: GUTTER }}>
        <View style={{ marginTop: 40 }}>{hero}</View>
        {account_}
        <View style={{ marginTop: 20 }}>{makeItYours}</View>
      </View>
      <View
        style={{ paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: insets.bottom + 16 }}
      >
        {openLibrary}
      </View>
    </View>
  );
}
